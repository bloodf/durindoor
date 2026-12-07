import { recordModelSpeed, SPEED_MODE } from "../../services/modelSpeed.js";
import { RESPONSES_ITEM } from "../../translator/schema/blocks.js";
import { OPENAI_FINISH } from "../../translator/schema/finishReasons.js";
import { codexBillingQuotaCode } from "../../shared/codexQuotaWindow.js";
import { invalidClassifierVerdict } from "./classifierVerdict.js";
import { collectAntigravityGeminiSSE } from "./antigravityGeminiNative.js";
import { responsesSearchToClaudeMessage } from "../../translator/response/responses-to-claude.js";
import { hasClaudeSearch } from "../../translator/concerns/searchRouting.js";
import { Buffer } from "node:buffer";
import { normalizeMistralContent } from "../../utils/arrayContentDelta.js";
import { convertResponsesStreamToJson } from "../../transformer/streamToJsonConverter.js";
import { claudeResponsesError, createErrorResult as createFormattedErrorResult, credentialErrorSecrets } from "../../utils/error.js";
import { readBodyWithTimeout, BodyReadTimeoutError } from "../../utils/bodyTimeout.js";
import { HTTP_STATUS, MAX_PROVIDER_BODY_BYTES, PROVIDER_BODY_TIMEOUT_MS, RESPONSE_BODY_TIMEOUT_MS } from "../../config/runtimeConfig.js";
import { EMPTY_CONTENT_COOLDOWN_MS, INCOHERENT_NON_STREAMING_RESPONSE_MESSAGE } from "../../config/errorConfig.js";
import { FORMATS, GEMINI_FAMILY_FORMATS } from "../../translator/formats.js";
import { initState } from "../../translator/index.js";
import { geminiToOpenAIResponse } from "../../translator/response/gemini-to-openai.js";
import { createSseFrameReader } from "../../utils/sseFrames.js";
import { PROVIDERS } from "../../config/providers.js";
import { buildRequestDetail, extractRequestConfig, saveUsageStats, formatDoneLine } from "./requestDetail.js";
import { projectCompletionToClientFormat, responsesApiToOpenAICompletion } from "../../translator/response/completionProjector.js";
import { logToolSemantics } from "../../utils/toolSemanticsTrace.js";
import { createResponsesToolNameResolver } from "../../translator/response/openai-responses.js";
import { extractReasoningText } from "../../translator/concerns/reasoning.js";
import { restoreClaudeToolNames, restoreGeminiToolNames, restoreOpenAIToolNames } from "../../translator/concerns/toolCall.js";
import { normalizeDsmlClaudeMessage, normalizeDsmlCompletion } from "../../translator/concerns/dsml.js";
import { toRequiredResponsesUsage } from "../../translator/concerns/usage.js";
import { normalizeInlineThinkingResponse } from "./inlineThinking.js";
import { classifyMaskedGatewayError, createUpstreamTerminalTracker } from "../../utils/streamTerminal.js";
import { applyReasoningVisibility } from "../../utils/reasoningVisibility.js";
import { unfenceJsonChoices } from "../../utils/jsonFence.js";
import { claudeToOpenAIResponse } from "../../translator/response/claude-to-openai.js";
import { claudeMessageDocumentToEventStream, parseJsonDocumentBehindEventStream } from "./nonStreamingJsonDocument.js";
import { decloakToolNames } from "../../utils/claudeCloaking.js";
import { resolvedModelHeaders } from "../../utils/routeResponseHeaders.js";
import { CLAUDE_BLOCK, CLAUDE_STOP } from "../../translator/schema/index.js";

// Responses-API providers (e.g. codex) may emit SSE without content-type + use Responses output shape
import { isObject, isString } from "../../utils/typeChecks.js";
const isResponsesProvider = (p) => PROVIDERS[p]?.format === FORMATS.OPENAI_RESPONSES;

// Claude Code classifier compat: detect classifier-shaped requests by the
// security-monitor system prompt or the "</block>" stop sequence, gated by the
// claudeClassifierCompat setting ("off" | "auto" | "always"). When enabled,
// Claude-shaped projections suppress the reasoning `thinking` block so the
// classifier's allow/deny decision is the only visible content.
function shouldEnableClaudeCompat(mode, sourceFormat, body) {
  if (sourceFormat !== FORMATS.CLAUDE) return false;
  if (mode === "always") return true;
  if (mode !== "auto") return false;
  const systemTexts = Array.isArray(body?.system) ?
  body.system.map((part) => isString(part?.text) ? part.text : "").filter(Boolean) :
  [];
  const stopSequences = Array.isArray(body?.stop_sequences) ? body.stop_sequences : [];
  return systemTexts.some((text) => text.includes("You are a security monitor for autonomous AI coding agents")) ||
  stopSequences.includes("</block>");
}

function parseSseEvents(rawSSE) {
  const reader = createSseFrameReader();
  const frames = [...reader.push(String(rawSSE || "")), ...reader.flush()];

  return frames.flatMap(({ eventName: rawEventName, data, dataLines }) => {
    if (dataLines.length === 0 || !data.trim()) return [];
    const eventName = rawEventName?.trim() || null;
    if (dataLines.length === 1 || data.trim() === "[DONE]") {
      return [{ eventName, data, done: data.trim() === "[DONE]" }];
    }
    try {
      JSON.parse(data);
      return [{ eventName, data, done: false }];
    } catch {
      return dataLines.
      filter((line) => line.trim()).
      map((line) => ({ eventName, data: line, done: line.trim() === "[DONE]" }));
    }
  });
}

// Synthetic slots sort after any real provider index, in arrival order.
const SYNTHETIC_TOOL_SLOT_BASE = 1_000_000;

function isJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Slot for one streamed tool-call fragment. `index` is optional and some providers
 * reuse it, so distinct ids (or, without ids, distinct names) stay apart (upstream #4511).
 */
function resolveToolSlot(accumulator, toolCall) {
  const slots = accumulator.slotByIndex ??= new Map();
  const byIndex = Number.isInteger(toolCall.index);
  const slot = byIndex ? slots.get(toolCall.index) ?? toolCall.index : accumulator.lastToolSlot ?? 0;
  const current = accumulator.toolCallMap.get(slot);
  const name = toolCall.function?.name;
  const known = toolCall.id ? accumulator.slotById?.get(toolCall.id) : undefined;
  let next = known ?? slot;
  // A new id after complete arguments begins another call even if its name arrives later.
  // Keep unnamed id replacements together while the prior arguments are incomplete.
  const startsCall = known === undefined && current && (toolCall.id ?
  current.id && (!byIndex || name || isJson(current.function.arguments)) :
  !byIndex && name && current.function.name && name !== current.function.name && isJson(current.function.arguments));
  if (startsCall) next = SYNTHETIC_TOOL_SLOT_BASE + accumulator.toolCallMap.size;
  if (byIndex) slots.set(toolCall.index, next);
  accumulator.lastToolSlot = next;
  return next;
}

function aggregateParsedChunks(chunks, fallbackModel, {
  format,
  providerBody,
  terminalObservations = null,
  synthesizedRawDone = false
}) {
  // Preserve an explicit SSE error even after partial content. A failed terminal
  // is not an empty completion; both non-stream consumers must reject it (#1355).
  const errorChunk = chunks.find((chunk) => chunk?.error);
  if (errorChunk) return {
    error: errorChunk.error,
    // A failed stream that already generated content must never be replayed.
    upstreamPartialOutput: chunks.some((chunk) => chunk?.upstreamPartialOutput === true ||
      chunk?.choices?.some((choice) => {
        const delta = choice?.delta;
        return Boolean(delta?.content || extractReasoningText(delta) || delta?.tool_calls?.length || delta?.audio);
      }) || chunk?.response?.candidates?.some((candidate) =>
      candidate.content?.parts?.length > 0) || chunk?.candidates?.some((candidate) => candidate.content?.parts?.length > 0))
  };
  const terminal = createUpstreamTerminalTracker({
    format,
    expectedChoiceCount: providerBody?.n,
    expectedCandidateCount: providerBody?.candidate_count ??
    providerBody?.candidateCount ??
    providerBody?.generationConfig?.candidateCount ??
    providerBody?.generation_config?.candidate_count
  });
  if (terminalObservations) {
    for (const observation of terminalObservations) terminal.observe(observation);
  } else {
    for (const chunk of chunks) terminal.observe({ chunk });
  }
  if (synthesizedRawDone) terminal.observe({ rawDone: true });
  if (chunks.length === 0) return null;
  // Upstream finish_reason "error" makes the terminal tracker fail. Still
  // aggregate so handleForcedSSEToJson can return the same incoherent-response
  // 502 as the non-stream coherence gate (#1330 / #1089) instead of the
  // generic "Invalid SSE" envelope — and never markSuccess on that path.
  if (terminal.outcome !== "success") {
    const hasErrorFinish = chunks.some((chunk) =>
      Array.isArray(chunk?.choices) &&
      chunk.choices.some((choice) => choice?.finish_reason === "error")
    );
    if (!hasErrorFinish) return null;
  }

  const first = chunks[0];
  const choicesByIndex = new Map();
  let usage = null;

  for (const chunk of chunks) {
    if (chunk?.usage && isObject(chunk.usage)) usage = chunk.usage;

    for (const [position, choice] of (chunk?.choices || []).entries()) {
      const choiceIndex = Number.isInteger(choice?.index) ? choice.index : position;
      if (!choicesByIndex.has(choiceIndex)) {
        choicesByIndex.set(choiceIndex, {
          index: choiceIndex,
          role: "assistant",
          contentParts: [],
          reasoningParts: [],
          audio: null,
          audioParts: [],
          transcriptParts: [],
          toolCallMap: new Map(),
          finishReason: null,
          nativeFinishReason: null
        });
      }

      const accumulator = choicesByIndex.get(choiceIndex);
      const delta = choice?.delta || {};
      if (isString(delta.role) && delta.role) accumulator.role = delta.role;
      if (isString(delta.content) && delta.content.length > 0) accumulator.contentParts.push(delta.content);
      if (delta.audio && isObject(delta.audio)) {
        accumulator.audio = { ...accumulator.audio, ...delta.audio };
        if (isString(delta.audio.data)) accumulator.audioParts.push(Buffer.from(delta.audio.data, "base64"));
        if (isString(delta.audio.transcript)) accumulator.transcriptParts.push(delta.audio.transcript);
      }
      if (delta.reasoning_encrypted_content) accumulator.reasoningEncryptedContent = delta.reasoning_encrypted_content;
      const reasoning = extractReasoningText(delta);
      if (reasoning) accumulator.reasoningParts.push(reasoning);
      if (choice?.finish_reason) accumulator.finishReason = choice.finish_reason;
      if (choice?.native_finish_reason) accumulator.nativeFinishReason = choice.native_finish_reason;

      // Tool-call indexes are scoped to a response choice, not the response.
      for (const toolCall of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
        const toolIndex = resolveToolSlot(accumulator, toolCall);
        if (!accumulator.toolCallMap.has(toolIndex)) {
          accumulator.toolCallMap.set(toolIndex, {
            id: toolCall.id || "",
            type: toolCall.type || "function",
            function: { name: "", arguments: "" }
          });
        }
        const existing = accumulator.toolCallMap.get(toolIndex);
        if (toolCall.id) {
          const ids = accumulator.slotById ??= new Map();
          if (existing.id && existing.id !== toolCall.id) ids.delete(existing.id);
          existing.id = toolCall.id;
          ids.set(toolCall.id, toolIndex);
        }
        if (toolCall.type) existing.type = toolCall.type;
        // Split names join, but an exact repeat of the whole name is skipped (upstream #4511).
        if (toolCall.function?.name && toolCall.function.name !== existing.function.name) existing.function.name += toolCall.function.name;
        if (toolCall.function?.arguments) existing.function.arguments += toolCall.function.arguments;
      }
    }
  }

  if (choicesByIndex.size === 0) {
    choicesByIndex.set(0, {
      index: 0,
      role: "assistant",
      contentParts: [],
      reasoningParts: [],
      toolCallMap: new Map(),
      finishReason: null
    });
  }

  const choices = [...choicesByIndex.values()].
  sort((left, right) => left.index - right.index).
  map((accumulator) => {
    const text = accumulator.contentParts.join("");
    const message = {
      role: accumulator.role,
      content: text || (accumulator.toolCallMap.size > 0 ? null : "")
    };
    if (accumulator.reasoningEncryptedContent) message.reasoning_encrypted_content = accumulator.reasoningEncryptedContent;
    if (accumulator.reasoningParts.length > 0) {
      message.reasoning_content = accumulator.reasoningParts.join("");
    }
    if (accumulator.audio) {
      message.audio = {
        ...accumulator.audio,
        ...(accumulator.audioParts.length ? { data: Buffer.concat(accumulator.audioParts).toString("base64") } : null),
        ...(accumulator.transcriptParts.length ? { transcript: accumulator.transcriptParts.join("") } : null)
      };
      if (!text) message.content = null;
    }
    if (accumulator.toolCallMap.size > 0) {
      message.tool_calls = [...accumulator.toolCallMap.entries()].
      sort((left, right) => left[0] - right[0]).
      map(([, toolCall]) => toolCall);
    }
    return {
      index: accumulator.index,
      message,
      // A turn with tool calls must not read as a plain stop (upstream #4511).
      finish_reason: accumulator.toolCallMap.size > 0 && (accumulator.finishReason || "stop") === "stop" ?
      "tool_calls" :
      accumulator.finishReason || "stop",
      ...(accumulator.nativeFinishReason ? { native_finish_reason: accumulator.nativeFinishReason } : null)
    };
  });

  const result = {
    id: first.id || `chatcmpl-${Date.now()}`,
    object: "chat.completion",
    created: first.created || Math.floor(Date.now() / 1000),
    model: first.model || fallbackModel || "unknown",
    choices
  };
  if (usage) result.usage = usage;
  return result;
}

/**
 * Parse OpenAI-style SSE text into a single chat completion JSON.
 * Used when provider forces streaming but client wants non-streaming.
 */
export function parseSSEToOpenAIResponse(rawSSE, fallbackModel, {
  format = FORMATS.OPENAI,
  providerBody = null,
  provider = null
} = {}) {
  const chunks = [];
  const terminalObservations = [];
  for (const { eventName, data, done } of parseSseEvents(rawSSE)) {
    if (done) {
      terminalObservations.push({ rawDone: true, eventName });
      continue;
    }
    try {
      const chunk = JSON.parse(data);
      if (provider === "mistral") for (const choice of chunk?.choices || []) normalizeMistralContent(choice?.delta);
      chunks.push(chunk);
      terminalObservations.push({ chunk, eventName });
    } catch {return null;}
  }
  return aggregateParsedChunks(chunks, fallbackModel, { format, providerBody, terminalObservations });
}

/**
 * Port 9router 56dbf466 through the fork's shared redacting error builder.
 * Never forward raw envelopes, coerce object/array status fields, or mark an
 * SSE error as successful usage. Finish-reason errors keep their separate 502.
 */
export function createSSEErrorResult(parsed, credentials = null, sourceFormat = FORMATS.OPENAI) {
  if (!parsed?.error) return null;
  const rawStatus = parsed.error.status;
  const candidate = isString(rawStatus) ? Number(rawStatus) : rawStatus;
  const status = Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ?
    candidate : HTTP_STATUS.BAD_GATEWAY;
  const message = isString(parsed.error.message) && parsed.error.message.trim() ?
    parsed.error.message : "Upstream SSE stream failed";
  return { ...createFormattedErrorResult(status, message, undefined, undefined, null, credentials, status, sourceFormat), quotaTerminalReason: "stream_error",
    ...(parsed.upstreamPartialOutput === true ? { upstreamPartialOutput: true } : null) };
}

/**
 * @param {{accountId: string|null, model: string|null}|null} [accountSignatures] - Antigravity only:
 *   persist signatures for this account and model family instead of the session store.
 */
export function parseGeminiSSEToOpenAIResponse(rawSSE, fallbackModel, providerBody, toolNameMap, clientTools = null, accountSignatures = null) {
  const state = { toolNameMap, clientTools, providerBody, ...(accountSignatures && { accountSignatures }) };
  const chunks = [];

  for (const { data, done } of parseSseEvents(rawSSE)) {
    if (done) continue;
    let parsed;
    try {parsed = JSON.parse(data);} catch {return null;}
    const translated = geminiToOpenAIResponse(parsed, state);
    if (translated) chunks.push(...translated);
  }

  return aggregateParsedChunks(chunks, fallbackModel, {
    format: FORMATS.OPENAI,
    providerBody,
    synthesizedRawDone: true
  });
}

const CLAUDE_TEXT_DELTA_FIELDS = { text_delta: "text", thinking_delta: "thinking", signature_delta: "signature" };

/**
 * Rebuild the Anthropic message from its stream events for Claude clients. The
 * Chat hop has no room for signatures, redacted thinking, block order,
 * stop_sequence or exclusive cache usage. Tool input was validated by the caller.
 */
function foldClaudeEventsToMessage(events) {
  let message = {};
  const blocks = new Map();
  const toolJson = new Map();

  for (const event of events) {
    if (event.type === "message_start") {
      message = event.message || {};
    } else if (event.type === "content_block_start") {
      blocks.set(event.index, event.content_block);
    } else if (event.type === "content_block_delta" && blocks.has(event.index)) {
      const block = blocks.get(event.index);
      const { type, partial_json: partialJson, citation } = event.delta || {};
      const field = CLAUDE_TEXT_DELTA_FIELDS[type];
      if (field) blocks.set(event.index, { ...block, [field]: (block[field] || "") + (event.delta[field] || "") });
      if (type === "citations_delta") blocks.set(event.index, { ...block, citations: [...(block.citations || []), citation] });
      if (type === "input_json_delta") toolJson.set(event.index, (toolJson.get(event.index) || "") + (partialJson || ""));
    } else if (event.type === "message_delta") {
      message = { ...message, ...event.delta, usage: { ...message.usage, ...event.usage } };
    }
  }

  const content = [];
  for (const index of [...blocks.keys()].sort((left, right) => left - right)) {
    const json = toolJson.get(index);
    let block = blocks.get(index);
    if (json) block = { ...block, input: JSON.parse(json) };
    content.push(block);
  }
  return { ...message, content };
}

/** Indexes of the blocks whose streamed tool input does not parse. */
function findIncompleteToolBlocks(events) {
  const toolJson = new Map();
  for (const { type, index, delta } of events) {
    if (type === "content_block_delta" && delta?.type === "input_json_delta") {
      toolJson.set(index, (toolJson.get(index) || "") + (delta.partial_json || ""));
    }
  }
  const incomplete = new Set();
  for (const [index, json] of toolJson) {
    if (!json) continue;
    try {JSON.parse(json);} catch {incomplete.add(index);}
  }
  return incomplete;
}

const isClaudeBlockEvent = (event) => ["content_block_start", "content_block_delta", "content_block_stop"].includes(event.type);

/**
 * Anthropic SSE from a Claude transport. Chunks go through the same converter as
 * streaming; the raw events drive the terminal check, so a missing message_stop
 * stays a 502. `completion` is null on failure, and the whole return is null when
 * the provider answered with Chat chunks despite its Claude transport.
 */
function parseClaudeSSE(rawSSE, fallbackModel, { providerBody, toolNameMap, nativeMessage }) {
  const parsedEvents = [];

  for (const { eventName, data, done } of parseSseEvents(rawSSE)) {
    if (done) continue;
    let event;
    try {event = JSON.parse(data);} catch {return { completion: null };}
    if (Array.isArray(event?.choices)) return null;
    if (eventName === "error" || event?.type === "error" || event?.error) {
      return { completion: { error: event?.error || {} } };
    }
    parsedEvents.push({ chunk: event, eventName });
  }

  const rawEvents = parsedEvents.map(({ chunk }) => chunk);
  const malformed = !rawEvents.some((event) => event.type === "message_start") ||
    rawEvents.some((event) => isClaudeBlockEvent(event) && !Number.isInteger(event.index));
  if (malformed) return { completion: null };

  const stopReason = rawEvents.findLast((event) => event.type === "message_delta" && event.delta?.stop_reason)?.delta.stop_reason;
  // Output cut off by max_tokens legitimately ends inside a tool's JSON. Any other
  // stop reason with unparseable input is a broken response.
  const incomplete = findIncompleteToolBlocks(rawEvents);
  if (incomplete.size > 0 && stopReason !== CLAUDE_STOP.MAX_TOKENS) return { completion: null };
  const terminalObservations = parsedEvents.filter(({ chunk }) => !(isClaudeBlockEvent(chunk) && incomplete.has(chunk.index)));

  const state = { toolCalls: new Map(), toolNameMap, providerBody, requestedModel: fallbackModel };
  const chunks = [];
  for (const { chunk } of terminalObservations) {
    // The converter keeps growing the tool_call it already emitted. A stream
    // serializes each chunk right away; buffering must snapshot it or the
    // arguments are counted twice.
    const translated = claudeToOpenAIResponse(chunk, state);
    if (translated) chunks.push(...structuredClone(translated));
  }

  const completion = aggregateParsedChunks(chunks, fallbackModel, { format: FORMATS.CLAUDE, providerBody, terminalObservations });
  // The Chat hop drops the 1-hour cache-write share, which only accounting needs.
  const oneHourWrite = state.usage?.cache_creation_1h_input_tokens;
  if (!completion || !nativeMessage) return { completion, stopReason, oneHourWrite };
  const message = foldClaudeEventsToMessage(terminalObservations.map(({ chunk }) => chunk));
  return { completion, stopReason, oneHourWrite, message: decloakToolNames(message, toolNameMap) };
}

/** Every choice ended with a plain "stop" and carried nothing the client can use. */
function isEmptyStopCompletion(completion) {
  return !(Number(completion.usage?.completion_tokens) > 0) && Array.isArray(completion.choices) &&
    completion.choices.every(({ finish_reason, message }) => finish_reason === "stop" &&
      !message?.content?.trim?.() && !message?.reasoning_content?.trim?.() &&
      !message?.reasoning_encrypted_content && !message?.audio && !message?.tool_calls?.length);
}

/** Same test as the streaming path's onEmptyStream gate. The Chat hop's synthetic " " does not count. */
function isEmptyClaudeCompletion(completion, stopReason) {
  const message = completion.choices?.[0]?.message;
  return stopReason !== CLAUDE_STOP.REFUSAL && stopReason !== CLAUDE_STOP.MAX_TOKENS &&
    !message?.content?.trim?.() &&
    !message?.tool_calls?.length &&
    !message?.reasoning_content?.trim?.() &&
    !(Number(completion.usage?.completion_tokens) > 0);
}

/** Overlay what the Chat hop loses onto the projected Claude response. */
function withNativeClaudeFields(projected, message, claudeCompat) {
  const hidden = [CLAUDE_BLOCK.THINKING, CLAUDE_BLOCK.REDACTED_THINKING];
  const content = claudeCompat ? message.content.filter((block) => !hidden.includes(block?.type)) : message.content;
  return {
    ...message,
    ...projected,
    id: message.id || projected.id,
    content: content.length > 0 ? content : [{ type: CLAUDE_BLOCK.TEXT, text: "" }],
    stop_reason: message.stop_reason || projected.stop_reason,
    stop_sequence: message.stop_sequence ?? null,
    usage: { ...projected.usage, ...message.usage }
  };
}

/**
 * Handle case: provider forced streaming but client wants JSON.
 * Supports both Codex/Responses API SSE and standard Chat Completions SSE.
 */
export async function handleForcedSSEToJson({ providerResponse, sourceFormat, targetFormat, provider, model, body, stream, translatedBody, finalBody, requestStartTime, connectionId, comboId = null, comboName = null, comboNoLog = false, apiKey, apiKeyId = null, billingEpoch, clientRawRequest, onRequestSuccess, trackDone, appendLog, toolNameMap, customToolNames, reqTag, log, usageEventId, claudeClassifierCompat, terminalProvenance = null, signal = null, responseBodyTimeoutMs = RESPONSE_BODY_TIMEOUT_MS, credentials = null, onEmptyStream = null, runtime }) {
  const createErrorResult = (status, message, resetsAt, errorBody, evidence, credentials, clientStatus) =>
    createFormattedErrorResult(status, message, resetsAt, errorBody, evidence, credentials, clientStatus, sourceFormat);
  const contentType = providerResponse.headers.get("content-type") || "";
  const isSSE = contentType.includes("text/event-stream") || contentType === "" && isResponsesProvider(provider);
  if (!isSSE) return null; // not handled here
  /** Upstream PR #3373: request translators emit arrays; projection uses Set membership. */
  const customToolNameSet = customToolNames instanceof Set ?
  customToolNames :
  new Set(customToolNames || []);

  const ctx = {
    provider, model, connectionId,
    request: extractRequestConfig(body, stream),
    providerRequest: finalBody || translatedBody || null
  };
  // This handler always delivers buffered JSON, including forced provider SSE.
  const observeSpeed = (completion, usage) => {
    try {
      const refused = completion?.choices?.some((choice) => choice?.message?.refusal) ||
        completion?.output?.some((item) => item?.content?.some((part) => part?.type === RESPONSES_ITEM.REFUSAL));
      const finished = completion?.object === "response" ? completion.status === "completed" :
        completion?.choices?.length > 0 && completion.choices.every((choice) =>
          [OPENAI_FINISH.STOP, OPENAI_FINISH.TOOL_CALLS].includes(choice?.finish_reason));
      const useful = completion?.output?.some((item) => item?.type === RESPONSES_ITEM.FUNCTION_CALL ||
        item?.content?.some((part) => part?.type === RESPONSES_ITEM.OUTPUT_TEXT && part.text?.trim())) ||
        completion?.choices?.some((choice) => choice?.message?.content?.trim?.() ||
          choice?.message?.reasoning_content?.trim?.() || choice?.message?.tool_calls?.length);
      if (!finished || refused || !useful || usage?.estimated || signal?.aborted) return;
      recordModelSpeed(provider, model, SPEED_MODE.JSON, usage?.completion_tokens ?? usage?.output_tokens, { total: Date.now() - requestStartTime });
    } catch {}
  };
  const sessionId = (finalBody || translatedBody)?.conversationState?.conversationId;
  const markSuccess = async () => {
    if (!onRequestSuccess || !["upstream", "validated"].includes(terminalProvenance)) return;
    try {await onRequestSuccess();}
    catch {console.error("[ChatCore] completed-response cleanup failed");}
  };

  try {
    // Codex/Responses API SSE path
    const isCodexResponsesApi = isResponsesProvider(provider) || targetFormat === FORMATS.OPENAI_RESPONSES;
    if (isCodexResponsesApi) {
      try {
        // Read the body once through the bounded reader. A forced-streaming
        // upstream can answer with one complete JSON response document under
        // the event-stream media type (OmniRoute #18377).
        const rawBody = await readBodyWithTimeout(providerResponse, {
          signal,
          maxBytes: MAX_PROVIDER_BODY_BYTES,
          timeoutMs: PROVIDER_BODY_TIMEOUT_MS
        });
        // Codex billing failures after generated output are terminal even for
        // JSON clients. Converting them to a generic 502 would replay generation.
        if (provider === "codex") {
          let generatedOutput = false;
          for (const { data, done } of parseSseEvents(rawBody)) {
            if (done) continue;
            let event;
            try { event = JSON.parse(data); } catch { continue; }
            const code = codexBillingQuotaCode(event);
            if (code) {
              const message = "Codex credential quota exhausted";
              const result = createErrorResult(429, message, undefined, { error: { code, type: "insufficient_quota", message } }, null, credentials, 429);
              result.upstreamPartialOutput = generatedOutput;
              return result;
            }
            if ((isString(event?.delta) && event.delta) || event?.type === "response.output_item.done" ||
                (event?.type === "response.output_item.added" && (event.item?.arguments || event.item?.encrypted_content || event.item?.content?.length))) generatedOutput = true;
          }
        }
        const jsonDocument = parseJsonDocumentBehindEventStream(rawBody, targetFormat);
        const documentError = jsonDocument ? createSSEErrorResult(jsonDocument.body, credentials, sourceFormat) : null;
        if (documentError) {
          appendLog({ status: `FAILED ${documentError.status}` });
          return documentError;
        }
        const jsonResponse = jsonDocument?.format === FORMATS.OPENAI_RESPONSES ?
        jsonDocument.body :
        await convertResponsesStreamToJson(new Response(rawBody).body, {
          signal,
          maxBytes: MAX_PROVIDER_BODY_BYTES,
          timeoutMs: PROVIDER_BODY_TIMEOUT_MS,
          throwOnTimeout: true
        });
        if (sourceFormat === FORMATS.CLAUDE && jsonResponse?.status === "failed" && jsonResponse.error) {
          const { status, error } = claudeResponsesError(jsonResponse.error, credentialErrorSecrets(credentials));
          appendLog({ status: `FAILED ${status}` });
          // Forward the merged error body and credentials so createErrorResult
          // preserves the mapped Claude error.type and redacts credential secrets.
          const errorBody = {
            error: {
              ...(isObject(jsonResponse.error) ? jsonResponse.error : null),
              ...error,
            },
          };
          return {
            ...createErrorResult(status, error.message, undefined, errorBody, null, credentials, status),
            quotaTerminalReason: "stream_error",
          };
        }
        if (!["completed", "incomplete"].includes(jsonResponse?.status)) {
          return createErrorResult(HTTP_STATUS.BAD_GATEWAY, "Provider stream ended before a coherent terminal");
        }
        const usage = jsonResponse.usage || {};
        // Written after the refusal gate: a refused reply is one failed row.
        const recordUsage = (failure = null) => {
          appendLog({ tokens: usage, status: failure || "200 OK" });
          saveUsageStats({ usageAttribution: clientRawRequest?.usageAttribution, provider, model, tokens: usage, connectionId, comboId, comboName, apiKey, apiKeyId, billingEpoch, endpoint: clientRawRequest?.endpoint, usageEventId, latency: { total: Date.now() - requestStartTime, ttft: 0 }, silent: true, ...(failure ? { status: "error" } : null), runtime });
        };
        if (log?.line) log.line(reqTag, "📊", formatDoneLine({ usage, latency: { total: Date.now() - requestStartTime }, provider, model, sessionId }));

        // Responses usage is already cache-inclusive after stream conversion.
        const inTokensForLog = usage.input_tokens || 0;

        // When the client asked for the Responses API format, return the converted JSON directly.
        // responsesApiToOpenAICompletion would project it to chat.completion shape and lose Responses fields.
        if (sourceFormat === FORMATS.OPENAI_RESPONSES) {
          recordUsage();
          restoreOpenAIToolNames(jsonResponse, toolNameMap);
          logToolSemantics(log, { source: sourceFormat, target: targetFormat, mode: "sse-json-responses", requestBody: body, translatedBody, providerBody: jsonResponse, clientBody: jsonResponse });

          const totalLatency = Date.now() - requestStartTime;
          runtime.saveRequestDetail(buildRequestDetail({
            comboNoLog,
            ...ctx,
            latency: { ttft: 0, total: totalLatency },
            tokens: { prompt_tokens: inTokensForLog, completion_tokens: usage.output_tokens || 0 },
            response: { content: jsonResponse.output?.map?.((o) => o.type === "message" ? o.content?.map?.((c) => c.type === "output_text" ? c.text : "").join("") : "").join("") || null, thinking: null, finish_reason: jsonResponse.status === "completed" ? "stop" : jsonResponse.status || "unknown" },
            status: "success"
          }, { endpoint: clientRawRequest?.endpoint || null })).catch(() => {});

          await markSuccess();
          const clientBody = jsonResponse.usage ? { ...jsonResponse, usage: toRequiredResponsesUsage(jsonResponse.usage) } : jsonResponse;
          const response = new Response(JSON.stringify(clientBody), { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", ...resolvedModelHeaders(provider, model) } });
          observeSpeed(jsonResponse, usage);
          return { success: true, response };
        }

        const openAICompletion = responsesApiToOpenAICompletion(jsonResponse, model, {
          chatCustomToolNames: sourceFormat === FORMATS.OPENAI ? initState(FORMATS.OPENAI, body).chatCustomToolNames : new Set(),
          toolNameMap
        });
        const claudeCompat = shouldEnableClaudeCompat(claudeClassifierCompat, sourceFormat, body);
        let finalResp = projectCompletionToClientFormat(openAICompletion, sourceFormat, { claudeCompat, model, customToolNames: customToolNameSet });
        // Compatibility projection must remain final for classifier-shaped responses.
        if (!claudeCompat && provider === "codex" && sourceFormat === FORMATS.CLAUDE && hasClaudeSearch(body)) {
          finalResp = responsesSearchToClaudeMessage(jsonResponse, finalResp, true);
        }
        if (invalidClassifierVerdict(sourceFormat, body, finalResp)) {
          recordUsage(`FAILED ${HTTP_STATUS.BAD_GATEWAY} (invalid classifier decision)`);
          return createErrorResult(HTTP_STATUS.BAD_GATEWAY, "Claude classifier returned an invalid decision");
        }
        recordUsage();
        // Chat clients get the projection as-is, so restore request-side aliases (#1406).
        if (sourceFormat === FORMATS.OPENAI) restoreOpenAIToolNames(finalResp, toolNameMap);
        if (GEMINI_FAMILY_FORMATS.has(sourceFormat)) restoreGeminiToolNames(finalResp, toolNameMap);
        if (sourceFormat === FORMATS.CLAUDE) restoreClaudeToolNames(finalResp, toolNameMap);
        logToolSemantics(log, { source: sourceFormat, target: targetFormat, mode: "sse-json-responses", requestBody: body, translatedBody, providerBody: jsonResponse, clientBody: finalResp });

        const totalLatency = Date.now() - requestStartTime;
        runtime.saveRequestDetail(buildRequestDetail({
          comboNoLog,
          ...ctx,
          latency: { ttft: 0, total: totalLatency },
          tokens: { prompt_tokens: openAICompletion.usage?.prompt_tokens ?? inTokensForLog, completion_tokens: usage.output_tokens || 0 },
          response: { content: openAICompletion.choices?.[0]?.message?.content || null, thinking: openAICompletion.choices?.[0]?.message?.reasoning_content || null, finish_reason: openAICompletion.choices?.[0]?.finish_reason || "unknown" },
          status: "success"
        }, { endpoint: clientRawRequest?.endpoint || null })).catch(() => {});

        await markSuccess();
        const response = new Response(JSON.stringify(unfenceJsonChoices(body, finalResp)), { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", ...resolvedModelHeaders(provider, model) } });
        if (jsonResponse.status === "completed") observeSpeed(openAICompletion, usage);
        return { success: true, response };
      } catch (err) {
        console.error(`[ChatCore] Responses API SSE→JSON failed: ${err?.name || "Error"}`);
        return {
          ...createErrorResult(err?.name === "AbortError" ? 499 : HTTP_STATUS.BAD_GATEWAY, err?.name === "AbortError" ? "Request aborted" : "Failed to convert streaming response to JSON"),
          quotaTerminalReason: err?.name === "AbortError" ?
          "abort" :
          err?.name === "TimeoutError" ? "timeout" : "stream_error"
        };
      }
    }

    // Standard Chat Completions SSE path
    try {
      const sseText = await readBodyWithTimeout(providerResponse, {
        signal,
        maxBytes: MAX_PROVIDER_BODY_BYTES,
        timeoutMs: responseBodyTimeoutMs
      });
      const isGeminiFamily = GEMINI_FAMILY_FORMATS.has(targetFormat);
      const accountSignatures = targetFormat === FORMATS.ANTIGRAVITY ?
      { accountId: connectionId || null, model: (finalBody || translatedBody)?.model || model } :
      null;
      const terminalFormat = [FORMATS.KIRO, FORMATS.COMMANDCODE, FORMATS.CURSOR].includes(targetFormat) ?
      targetFormat :
      FORMATS.OPENAI;
      const claudeSSE = targetFormat === FORMATS.CLAUDE ?
      parseClaudeSSE(sseText, model, {
        providerBody: finalBody || translatedBody,
        toolNameMap,
        nativeMessage: sourceFormat === FORMATS.CLAUDE
      }) :
      null;
      let parsed = claudeSSE ? claudeSSE.completion : isGeminiFamily ?
      parseGeminiSSEToOpenAIResponse(sseText, model, finalBody || translatedBody, toolNameMap, Array.isArray(body?.tools) ? body.tools : null, accountSignatures) :
      parseSSEToOpenAIResponse(sseText, model, {
        format: terminalFormat,
        providerBody: finalBody || translatedBody,
        provider
      });
      if (!parsed && clientRawRequest?.geminiNativeResponse === true && ["antigravity", "agy"].includes(provider) && targetFormat === FORMATS.ANTIGRAVITY) {
        const native = collectAntigravityGeminiSSE(sseText, toolNameMap);
        if (native.candidates?.length) {
          parsed = parseGeminiSSEToOpenAIResponse(`data: ${JSON.stringify(native)}\n\n`, model, finalBody || translatedBody, toolNameMap, null, accountSignatures);
        }
      }
      // A forced-streaming upstream can answer with one complete JSON response
      // document under the event-stream media type (OmniRoute #18377). The
      // document is the response it describes, so read it as one instead of
      // failing the request as an invalid event stream.
      const jsonDocument = parsed ? null : parseJsonDocumentBehindEventStream(sseText, targetFormat);
      if (jsonDocument) {
        const documentError = createSSEErrorResult(jsonDocument.body, credentials, sourceFormat);
        if (documentError) {
          appendLog({ status: `FAILED ${documentError.status}` });
          return documentError;
        }
        if (jsonDocument.format === FORMATS.CLAUDE) {
          // A complete Claude message is the same turn as the events that would
          // have produced it, so the Claude parser serves both shapes.
          const documentSSE = parseClaudeSSE(claudeMessageDocumentToEventStream(jsonDocument.body), model, {
            providerBody: finalBody || translatedBody,
            toolNameMap,
            nativeMessage: sourceFormat === FORMATS.CLAUDE
          });
          parsed = documentSSE?.completion || null;
        } else if (jsonDocument.format === FORMATS.OPENAI_RESPONSES) {
          parsed = responsesApiToOpenAICompletion(jsonDocument.body, model, {
            chatCustomToolNames: sourceFormat === FORMATS.OPENAI ? initState(FORMATS.OPENAI, body).chatCustomToolNames : new Set(),
            toolNameMap
          });
        } else {
          parsed = jsonDocument.body;
        }
      }
      if (!parsed) {
        appendLog({ status: `FAILED ${HTTP_STATUS.BAD_GATEWAY}` });
        return createErrorResult(HTTP_STATUS.BAD_GATEWAY, "Invalid SSE response for non-streaming request");
      }
      const sseError = createSSEErrorResult(parsed, credentials, sourceFormat);
      if (sseError) {
        appendLog({ status: `FAILED ${sseError.status}` });
        return sseError;
      }

      const inlineThinking = normalizeInlineThinkingResponse(parsed, { provider, model, targetFormat });
      parsed = inlineThinking.responseBody;

      /**
       * DeepSeek encodes tool calls as DSML text. The streaming path decodes
       * those frames chunk by chunk (translator/concerns/dsml.js); this buffered
       * path joins the very same frames into plain text first, so decode them
       * here — before the client-format projection — or the client receives the
       * raw markup instead of a structured tool call. Frames the parser does
       * not recognize stay literal text, and non-DeepSeek models are untouched.
       */
      const dsmlModel = finalBody?.model || model;
      parsed = normalizeDsmlCompletion(parsed, dsmlModel, provider);
      // The native Claude message overlays the projection, so its own text
      // blocks need the same decode (DeepSeek also serves a Claude transport).
      if (claudeSSE?.message) normalizeDsmlClaudeMessage(claudeSSE.message, dsmlModel, provider);

      const maskedGatewayError = classifyMaskedGatewayError(parsed);
      if (maskedGatewayError) {
        appendLog({ status: `FAILED ${HTTP_STATUS.BAD_GATEWAY}` });
        return createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Upstream provider error: ${maskedGatewayError}`);
      }

      // Match non-stream isCoherentOpenAICompletion: allowlist only the exact
      // hub finish_reason "error". Do not project to Claude/Gemini or markSuccess.
      const hasErrorFinish = Array.isArray(parsed.choices) &&
        parsed.choices.some((choice) => choice?.finish_reason === "error");
      if (hasErrorFinish) {
        appendLog({ status: `FAILED ${HTTP_STATUS.BAD_GATEWAY}` });
        return createErrorResult(
          HTTP_STATUS.BAD_GATEWAY,
          INCOHERENT_NON_STREAMING_RESPONSE_MESSAGE
        );
      }

      // A plain stop with no output and no billed tokens is a failed attempt, as on
      // the non-streaming path (upstream 9router #5864). Claude keeps its own
      // cooldown below; Antigravity's empty stop is a real answer.
      if (!claudeSSE && provider !== "antigravity" && provider !== "agy" && isEmptyStopCompletion(parsed)) {
        appendLog({ status: `FAILED ${HTTP_STATUS.BAD_GATEWAY} (empty content)` });
        return createErrorResult(HTTP_STATUS.BAD_GATEWAY, `Empty response content from ${provider}/${model}`, Date.now() + EMPTY_CONTENT_COOLDOWN_MS);
      }

      const emptyOutput = claudeSSE && isEmptyClaudeCompletion(parsed, claudeSSE.stopReason);
      const usage = parsed.usage || {};
      const billedUsage = claudeSSE?.oneHourWrite === undefined ? usage :
        { ...usage, cache_creation_1h_input_tokens: claudeSSE.oneHourWrite };
      // Written after the refusal gate: a refused reply is one failed row.
      const recordUsage = (failure = null) => {
        appendLog({ tokens: usage, status: failure || "200 OK" });
        saveUsageStats({ usageAttribution: clientRawRequest?.usageAttribution, provider, model, tokens: billedUsage, connectionId, comboId, comboName, apiKey, apiKeyId, billingEpoch, endpoint: clientRawRequest?.endpoint, usageEventId, latency: { total: Date.now() - requestStartTime, ttft: 0 }, silent: true, ...(failure ? { status: "error" } : null), runtime });
      };
      if (log?.line) log.line(reqTag, "📊", formatDoneLine({ usage, latency: { total: Date.now() - requestStartTime }, provider, model, sessionId }));

      const totalLatency = Date.now() - requestStartTime;
      runtime.saveRequestDetail(buildRequestDetail({
        comboNoLog,
        ...ctx,
        latency: { ttft: 0, total: totalLatency },
        tokens: usage,
        response: {
          content: parsed.choices?.[0]?.message?.content || null,
          thinking: parsed.choices?.[0]?.message?.reasoning_content || null,
          finish_reason: parsed.choices?.[0]?.finish_reason || "unknown"
        },
        status: "success"
      }, { endpoint: clientRawRequest?.endpoint || null })).catch(() => {});

      // OpenAI reasoning is preserved unless the client or deployment explicitly opts out.
      const claudeCompat = shouldEnableClaudeCompat(claudeClassifierCompat, sourceFormat, body);
      if (sourceFormat !== FORMATS.CLAUDE) {
        applyReasoningVisibility(parsed, clientRawRequest);
      }

      // Provider-only metering fields (e.g. Kiro credits) must not reach the
      // client in any client format — the Claude/Gemini projections rebuild
      // usage from prompt/completion tokens and would otherwise drop them (and
      // full format-filtering here would zero Claude's input/output tokens).
      // Accounting above already consumed the raw usage; strip only the
      // provider-only keys on a clone used for the client-facing projection.
      let clientUsage = parsed.usage;
      if (clientUsage) {
        const { kiro_credits, kiro_credit_unit, ...rest } = clientUsage;
        clientUsage = rest;
      }
      const clientParsed = clientUsage ? { ...parsed, usage: clientUsage } : parsed;
      const resolveToolName = sourceFormat === FORMATS.OPENAI_RESPONSES || sourceFormat === FORMATS.OPENAI_RESPONSE ? createResponsesToolNameResolver(body, toolNameMap) : undefined;
      const projected = projectCompletionToClientFormat(clientParsed, sourceFormat, { claudeCompat, model, customToolNames: customToolNameSet, resolveToolName });
      const nativeGemini = clientRawRequest?.geminiNativeResponse === true && ["antigravity", "agy"].includes(provider) && targetFormat === FORMATS.ANTIGRAVITY;
      const finalResp = nativeGemini ? collectAntigravityGeminiSSE(sseText, toolNameMap) : claudeSSE?.message ? withNativeClaudeFields(projected, claudeSSE.message, claudeCompat) : projected;
      if (invalidClassifierVerdict(sourceFormat, body, finalResp)) {
        recordUsage(`FAILED ${HTTP_STATUS.BAD_GATEWAY} (invalid classifier decision)`);
        return createErrorResult(HTTP_STATUS.BAD_GATEWAY, "Claude classifier returned an invalid decision");
      }
      recordUsage();
      // Chat clients get the projection as-is, so restore request-side aliases (#1406).
      if (sourceFormat === FORMATS.OPENAI) restoreOpenAIToolNames(finalResp, toolNameMap);
      if (GEMINI_FAMILY_FORMATS.has(sourceFormat)) restoreGeminiToolNames(finalResp, toolNameMap);
      if (sourceFormat === FORMATS.CLAUDE) restoreClaudeToolNames(finalResp, toolNameMap);
      logToolSemantics(log, { source: sourceFormat, target: targetFormat, mode: "sse-json-chat", requestBody: body, translatedBody, providerBody: parsed, clientBody: finalResp });

      await markSuccess();
      if (emptyOutput && onEmptyStream) {
        log?.warn?.("CHATCORE", `${provider}/${model} stream completed with no usable output`);
        try {Promise.resolve(onEmptyStream()).catch(() => console.error("[ChatCore] empty-stream cooldown failed"));}
        catch {console.error("[ChatCore] empty-stream cooldown failed");}
      }
      const responseHeaders = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", ...resolvedModelHeaders(provider, model) };
      if (nativeGemini) responseHeaders["x-durindoor-internal-gemini-native"] = "1";
      const response = new Response(JSON.stringify(unfenceJsonChoices(body, finalResp)), { headers: responseHeaders });
      if (!emptyOutput) observeSpeed(parsed, usage);
      return { success: true, response };
    } catch (err) {
      console.error(`[ChatCore] Chat Completions SSE→JSON failed: ${err?.name || "Error"}`);
      const status = err?.name === "AbortError" ?
      499 :
      err instanceof BodyReadTimeoutError ? HTTP_STATUS.GATEWAY_TIMEOUT : HTTP_STATUS.BAD_GATEWAY;
      return {
        ...createErrorResult(status, err?.name === "AbortError" ? "Request aborted" : err instanceof BodyReadTimeoutError ? "Provider response body timed out" : "Failed to convert streaming response to JSON"),
        quotaTerminalReason: err?.name === "AbortError" ?
        "abort" :
        err instanceof BodyReadTimeoutError ? "timeout" : "stream_error"
      };
    }
  } finally {
    trackDone();
  }
}
