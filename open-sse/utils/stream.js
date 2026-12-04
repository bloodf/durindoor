import { hasResponsesSnapshotOutput } from "./emptyStreamTerminal.js";
import { translateResponse, initState } from "../translator/index.js";
import { parseSseFrame } from "./sseFrames.js";
import { FORMATS } from "../translator/formats.js";
import { extractUsage, mergeUsage, refreshProvisionalOutput, resolveProvisionalOutput, hasValidUsage, estimateInputTokens, estimateOutputTokens, formatUsage, logUsage, addBufferToUsage, filterUsageForFormat, COLORS } from "./usageTracking.js";
import { attachTokensPerSecond } from "./generationThroughput.js";
import { parseSSELine, formatSSE } from "./streamHelpers.js";
import { CLAUDE_BLOCK } from "../translator/schema/index.js";
import { createResponsesOutputBackfill } from "./responsesOutputBackfill.js";
import { createResponsesSequenceReplayTracker } from "./responsesSequenceReplay.js";
import { dbg, isDebugEnabled } from "./debugLog.js";
import { createThinkTagStreamExtractor } from "./thinkStripper.js";
import { resolveInlineThinkingFormat } from "./inlineThinking.js";
import { INLINE_THINKING_FORMATS } from "../providers/schema.js";
import { appendReasoningText, extractReasoningText } from "../translator/concerns/reasoning.js";
import { CLAUDE_STOP, OPENAI_FINISH } from "../translator/schema/finishReasons.js";
import { normalizeOpenAIFinish } from "../translator/concerns/finishReason.js";
import { choiceHasOutput, classifyMaskedGatewayError, createUpstreamTerminalTracker } from "./streamTerminal.js";
import { normalizeArrayContentChunk } from "./arrayContentDelta.js";
import { advancePendingSseLineBytes, MAX_PENDING_SSE_LINE_BYTES } from "./pendingSseLine.js";
import { isProviderKeepaliveEvent } from "./providerKeepalive.js";
import {
  createMinimaxThinkingStreamState,
  isMinimaxThinkingProvider,
  sanitizeMinimaxDelta,
  shouldOmitStreamReasoning } from
"./minimaxThinkingStream.js";

import { SSE_DONE, SSE_HEADERS, SSE_HEADERS_NO_BUFFER } from "./sseConstants.js";
import { isBoolean, isFunction, isNumber, isObject, isRecord, isString } from "../../src/shared/utils/typeChecks.js";
import { credentialErrorSecrets } from "./error.js";
import { STREAM_MODE, sharedEncoder, sseLineData, startsSplitData } from "./streamStages/shared.js";
import { processPassthroughLine, flushPassthroughStream } from "./streamStages/passthrough.js";
import { processTranslateLine, flushTranslateStream } from "./streamStages/translate.js";

export { COLORS, formatSSE };
export { SSE_DONE, SSE_HEADERS, SSE_HEADERS_NO_BUFFER };

const sseLineEvent = (line) => parseSseFrame(line).eventName?.trim() || null;

/** One `data:` line for held lines that form a single JSON value, else null. */
function joinSplitData(lines) {
  const { data } = parseSseFrame(lines.map((line) => line.trim()).join("\n"));
  try {JSON.parse(data);} catch {return null;}
  const eol = lines[0].endsWith("\r") ? "\r" : "";
  return {
    others: lines.filter((line) => sseLineData(line.trim()) === null),
    // Newlines between JSON tokens are whitespace.
    line: `data: ${data.replace(/\n/g, " ")}${eol}`
  };
}

/**
 * Create unified SSE transform stream
 * @param {object} options
 * @param {string} options.mode - Stream mode: translate, passthrough
 * @param {string} options.targetFormat - Provider format (for translate mode)
 * @param {string} options.sourceFormat - Client format (for translate mode)
 * @param {string} options.provider - Provider name
 * @param {object} options.reqLogger - Request logger instance
 * @param {string} options.model - Model name
 * @param {string} options.connectionId - Connection ID for usage tracking
 * @param {object} options.body - Request body (for input token estimation)
 * @param {function} options.onStreamComplete - Callback when stream completes (content, usage)
 * @param {string} options.apiKey - API key for usage tracking
 * @param {{appendRequestLog: function(object): Promise<void>}} options.runtime - Required host
 *   bindings; `appendRequestLog` receives the terminal request-log status lines
 * @throws {TypeError} When `options.runtime.appendRequestLog` is not a function
 */
export function createSSEStream(options = {}) {
  const {
    mode = STREAM_MODE.TRANSLATE,
    targetFormat,
    sourceFormat,
    provider = null,
    reqLogger = null,
    toolNameMap = null,
    claudeCloaked = false,
    model = null,
    connectionId = null,
    body = null,
    onStreamComplete = null,
    onCoherentTerminal = null,
    providerBody = null,
    apiKey = null,
    claudeClassifierCompat = "off",
    credentials = null,
    nativeGemini = false,
    runtime
  } = options;
  if (!isFunction(runtime?.appendRequestLog)) {
    throw new TypeError("stream runtime is missing: appendRequestLog");
  }

  // Selected/refreshed credential values redacted from the PUBLIC translated error only.
  const errorSecrets = credentialErrorSecrets(credentials);
  let buffer = "";
  let pendingLineBytes = 0;
  // OpenAI SDK consumers can attempt to decode field-only SSE events as JSON.
  // Hold their framing until a data line proves the event has a payload.
  const filterEmptyOpenAIFrames = mode === STREAM_MODE.PASSTHROUGH && targetFormat === FORMATS.OPENAI;
  let pendingSSEFields = "";
  let sseFrameHasData = false;
  let sseFrameHasComment = false;
  // Responses passthrough: the upstream speaks the Responses protocol and the
  // client wants it unchanged, so the frames are forwarded as they arrive.
  const responsesPassthrough = mode === STREAM_MODE.PASSTHROUGH && targetFormat === FORMATS.OPENAI_RESPONSES;
  const backfillResponsesOutput = responsesPassthrough ? createResponsesOutputBackfill() : null;
  // Empty provider keepalive blocks can crash strict SDK JSON parsing.
  // Filter only those blocks in Chat and Responses passthrough (OmniRoute
  // #1146). Claude passthrough keeps its
  // genuine `event: ping` frames, and the gateway-generated keepalives never
  // travel through this transform.
  const filterProviderKeepalive = mode === STREAM_MODE.PASSTHROUGH &&
    (targetFormat === FORMATS.OPENAI || targetFormat === FORMATS.OPENAI_RESPONSES);
  let keepaliveCandidate = [];
  let keepaliveCandidateSize = 0;
  let keepaliveFrameStart = true;
  // Replayed Responses events (a reconnect re-sending an already forwarded
  // sequence_number) are dropped before they reach the client.
  const responsesReplay = createResponsesSequenceReplayTracker();
  // Passthrough tool-call (choice, index) keys already opened on the client wire.
  const openedToolCalls = new Set();
  let usage = null;
  // The request body is fixed for the stream, so it is serialized at most once
  // however many events need an estimate (OmniRoute #20466).
  let inputEstimate = null;
  // Unbuffered: this is the value that gets recorded. Each client copy adds the
  // context margin itself, once (9router #3913).
  const estimateStreamUsage = (outputLength, format) => {
    inputEstimate ??= estimateInputTokens(body);
    return formatUsage(inputEstimate, estimateOutputTokens(outputLength), format, { buffer: false });
  };
  // Delay estimates for clients requesting an OpenAI usage trailer.
  let pendingUsageEstimate = false;
  let usageChunkMeta = {};

  // Per-stream decoder with stream:true to correctly handle multi-byte chars split across chunks
  const decoder = new TextDecoder("utf-8", { fatal: false });

  const claudeCompatMode = claudeClassifierCompat || "off";
  const systemTexts = Array.isArray(body?.system) ?
  body.system.map((part) => isString(part?.text) ? part.text : "").filter(Boolean) :
  [];
  const stopSequences = Array.isArray(body?.stop_sequences) ? body.stop_sequences : [];
  const isClaudeClassifierRequest =
  sourceFormat === FORMATS.CLAUDE && (
  systemTexts.some((text) => text.includes("You are a security monitor for autonomous AI coding agents")) ||
  stopSequences.includes("</block>"));

  const claudeCompat =
  sourceFormat === FORMATS.CLAUDE && (
  claudeCompatMode === "always" ||
  claudeCompatMode === "auto" && isClaudeClassifierRequest);

  // MiniMax M3 passthrough: peel leaked thinking markers from delta.content into
  // reasoning_content, then (openai transport only) strip reasoning fields so
  // OpenAI clients (OpenCode) don't render them. Ported from upstream PR #2525.
  const minimaxThinkingState = mode === STREAM_MODE.PASSTHROUGH &&
  isMinimaxThinkingProvider(provider) &&
  targetFormat === FORMATS.OPENAI ?
  createMinimaxThinkingStreamState() :
  null;

  // The compatibility parser is enabled only by exact provider transport/model
  // metadata. State is isolated by OpenAI choice index.
  const extractInlineThinking = mode === STREAM_MODE.PASSTHROUGH &&
  resolveInlineThinkingFormat(provider, model, targetFormat) === INLINE_THINKING_FORMATS.THINK_TAGS;
  // When the inline-thinking extractor owns <think> peeling for this provider/model
  // (registry quirks.inlineThinking), the upstream-#2525 sanitizer must not also
  // rewrite delta.content — the extractor's fail-open byte-for-byte contract wins.
  const sanitizeMinimaxThinking = minimaxThinkingState && !extractInlineThinking;
  const omitStreamReasoning = sanitizeMinimaxThinking && shouldOmitStreamReasoning(provider);

  const state = mode === STREAM_MODE.TRANSLATE ?
  { ...initState(sourceFormat, body || providerBody), requestedModel: model, searchEnabled: provider === "codex" && sourceFormat === FORMATS.CLAUDE && body?.tools?.some(tool => tool?.type === "web_search_20250305"), provider, toolNameMap, clientTools: Array.isArray(body?.tools) ? body.tools : null, providerBody, model, dsmlModel: providerBody?.model || model, signatureNamespace: connectionId, sessionId: credentials?._clientSessionId || null, ...(claudeCompat && { claudeCompat: true }) } :
  null;
  // Keep a compact completion view while chunks flow. Unlike retained request
  // diagnostics, this sees terminal metadata even when callers cap raw events.
  const providerSummary = (() => {
    const MAX_MODEL = 256;
    const MAX_ID = 256;
    const MAX_TEXT = 64 * 1024;
    const MAX_REASONING = 32 * 1024;
    const MAX_FIELD = 16 * 1024;
    const MAX_TOOLS = 64;
    const MAX_PARTS = 256;
    const MAX_USAGE_FIELDS = 64;
    const format = mode === STREAM_MODE.TRANSLATE ? targetFormat : sourceFormat || targetFormat;
    const isResponses = format === FORMATS.OPENAI_RESPONSES || format === FORMATS.OPENAI_RESPONSE;
    const isClaude = format === FORMATS.CLAUDE;
    const isGemini = format === FORMATS.GEMINI || format === FORMATS.GEMINI_CLI || format === FORMATS.ANTIGRAVITY;
    const bounded = (value, limit = MAX_FIELD) => isString(value) ? value.slice(0, limit) : "";
    const append = (current, value, limit) => current.length >= limit ? current : current + bounded(value, limit - current.length);
    const scalarUsage = (value) => {
      if (!value || !isObject(value) || Array.isArray(value)) return null;
      const result = {};
      let accepted = 0;
      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        const item = value[key];
        if (!isNumber(item) && !isBoolean(item) && !isString(item)) continue;
        if (accepted++ >= MAX_USAGE_FIELDS) break;
        result[bounded(key, 64)] = isString(item) ? bounded(item) : item;
      }
      return result;
    };
    const projectResponse = (value) => {
      if (!value || !isObject(value) || Array.isArray(value)) return null;
      return {
        id: bounded(value.id, MAX_ID),
        model: bounded(value.model, MAX_MODEL),
        status: bounded(value.status, 64),
        created_at: isNumber(value.created_at) ? value.created_at : undefined,
        usage: scalarUsage(value.usage)
      };
    };
    let sawAny = false;
    let summaryModel = bounded(model, MAX_MODEL);
    let summaryUsage = null;
    let content = "";
    let reasoning = "";
    let finishReason = null;
    const toolCalls = new Map();
    let response = null;
    let completedResponse = null;
    let responseText = "";
    const responseTools = new Map();
    const claudeBlocks = new Map();
    let claudeId = "";
    let claudeRole = "assistant";
    let claudeStopReason = "end_turn";
    let claudeStopSequence = null;
    let sawClaudeMessageStart = false;
    let sawClaudeMessageStop = false;
    const geminiParts = [];
    let geminiRole = "model";
    let geminiFinishReason = "STOP";
    const boundedObject = (value) => {
      if (isString(value)) {
        try {return JSON.parse(bounded(value));} catch {return {};}
      }
      if (!value || !isObject(value) || Array.isArray(value)) return {};
      const text = JSON.stringify(value);
      if (text === undefined || text.length > MAX_FIELD) return {};
      try {return JSON.parse(text);} catch {return {};}
    };
    const appendGeminiPart = (part) => {
      const last = geminiParts.at(-1);
      if (last?.text && part.text && Boolean(last.thought) === Boolean(part.thought)) last.text = append(last.text, part.text, MAX_FIELD);else
      if (geminiParts.length < MAX_PARTS) geminiParts.push(part.text ? { text: bounded(part.text), ...(part.thought === true ? { thought: true } : null) } : { functionCall: { name: bounded(part.functionCall?.name, 256), args: boundedObject(part.functionCall?.args) } });
    };
    return {
      ingest(rawChunk) {
        if (!rawChunk || !isObject(rawChunk) || Array.isArray(rawChunk)) return;
        const chunk = isGemini && rawChunk.response && isObject(rawChunk.response) && !Array.isArray(rawChunk.response) ? rawChunk.response : rawChunk;
        if (!Object.keys(chunk).length) return;
        if (isResponses) {
          sawAny = true;
          if (chunk.type === "response.completed") completedResponse = projectResponse(chunk.response);
          if (chunk.response) response = projectResponse(chunk.response);else
          if (chunk.object === "response") response = projectResponse(chunk);
          if (chunk.type === "response.output_text.delta") responseText = append(responseText, chunk.delta, MAX_TEXT);
          if (chunk.usage) summaryUsage = scalarUsage(chunk.usage);else
          if (chunk.response?.usage) summaryUsage = scalarUsage(chunk.response.usage);
          const item = chunk.item;
          const outputIndex = Number.isSafeInteger(chunk.output_index) ? chunk.output_index : null;
          if (chunk.type === "response.output_item.added" && item?.type === "function_call" && responseTools.size < MAX_TOOLS) {
            const key = outputIndex ?? bounded(item.id, MAX_ID);
            responseTools.set(key, { id: bounded(item.id, MAX_ID), type: "function_call", call_id: bounded(item.call_id, MAX_ID), name: bounded(item.name, 256), arguments: bounded(item.arguments) });
          } else if (chunk.type === "response.function_call_arguments.delta" || chunk.type === "response.function_call_arguments.done") {
            const key = outputIndex ?? bounded(chunk.item_id, MAX_ID);
            const tool = responseTools.get(key);
            if (tool) tool.arguments = chunk.type.endsWith(".done") ? bounded(chunk.arguments) : append(tool.arguments, chunk.delta, MAX_FIELD);
          } else if (chunk.type === "response.output_item.done" && item?.type === "function_call") {
            const key = outputIndex ?? bounded(item.id, MAX_ID);
            const tool = responseTools.get(key);
            if (tool) Object.assign(tool, { id: bounded(item.id, MAX_ID), call_id: bounded(item.call_id, MAX_ID), name: bounded(item.name, 256), arguments: bounded(item.arguments) || tool.arguments });
          }
          return;
        }
        if (isClaude) {
          sawAny = true;
          if (chunk.type === "message_start") {
            const message = chunk.message || {};
            sawClaudeMessageStart = Array.isArray(message.content);
            claudeId = bounded(message.id, MAX_ID) || claudeId;
            summaryModel = bounded(message.model, MAX_MODEL) || summaryModel;
            claudeRole = bounded(message.role, 32) || claudeRole;
            if (message.usage) summaryUsage = mergeUsage(summaryUsage, scalarUsage(message.usage));
          } else if (chunk.type === "content_block_start") {
            const key = Number.isSafeInteger(chunk.index) ? chunk.index : claudeBlocks.size;
            if (claudeBlocks.size < MAX_PARTS || claudeBlocks.has(key)) {
              const block = chunk.content_block || {};
              claudeBlocks.set(key, { type: bounded(block.type, 32), id: bounded(block.id, MAX_ID), name: bounded(block.name, 256), text: bounded(block.text), thinking: bounded(block.thinking), signature: bounded(block.signature, MAX_ID), inputJson: "" });
            }
          } else if (chunk.type === "content_block_delta") {
            const key = Number.isSafeInteger(chunk.index) ? chunk.index : 0;
            const delta = chunk.delta || {};
            const block = claudeBlocks.get(key);
            if (block) {
              if (delta.type === "input_json_delta") block.inputJson = append(block.inputJson, delta.partial_json, MAX_FIELD);else
              if (delta.type === "thinking_delta" || isString(delta.thinking)) block.thinking = append(block.thinking, delta.thinking, MAX_FIELD);else
              block.text = append(block.text, delta.text, MAX_FIELD);
            }
          } else if (chunk.type === "message_delta") {
            claudeStopReason = bounded(chunk.delta?.stop_reason, 64) || claudeStopReason;
            claudeStopSequence = bounded(chunk.delta?.stop_sequence, MAX_FIELD) || claudeStopSequence;
            if (chunk.usage) summaryUsage = mergeUsage(summaryUsage, scalarUsage(chunk.usage));
          } else {
            if (chunk.type === "message_stop") sawClaudeMessageStop = true;
            if (chunk.usage) summaryUsage = mergeUsage(summaryUsage, scalarUsage(chunk.usage));
          }
          return;
        }
        if (isGemini) {
          sawAny = true;
          summaryModel = bounded(chunk.modelVersion, MAX_MODEL) || summaryModel;
          if (chunk.usageMetadata) summaryUsage = mergeUsage(summaryUsage, scalarUsage(chunk.usageMetadata));
          const candidate = chunk.candidates?.[0] || {};
          geminiFinishReason = bounded(candidate.finishReason, 64) || geminiFinishReason;
          const candidateContent = candidate.content || {};
          geminiRole = bounded(candidateContent.role, 32) || geminiRole;
          for (const part of candidateContent.parts || []) {
            if (part?.functionCall || isString(part?.text)) appendGeminiPart(part);
          }
          return;
        }
        if (!Array.isArray(chunk.choices)) return;
        sawAny = true;
        summaryModel = bounded(chunk.model, MAX_MODEL) || summaryModel;
        if (chunk.usage) summaryUsage = mergeUsage(summaryUsage, scalarUsage(chunk.usage));
        for (const [position, choice] of chunk.choices.entries()) {
          const delta = choice?.delta;
          content = append(content, delta?.content, MAX_TEXT);
          reasoning = append(reasoning, extractReasoningText(delta), MAX_REASONING);
          finishReason = bounded(choice?.finish_reason, 64) || finishReason;
          for (const [toolPosition, toolCall] of (delta?.tool_calls || []).entries()) {
            const index = Number.isSafeInteger(toolCall.index) ? toolCall.index : toolPosition;
            const current = toolCalls.get(index) || toolCalls.get(`id:${toolCall.id}`);
            if (!current && new Set(toolCalls.values()).size >= MAX_TOOLS) continue;
            const tool = current || { index, id: "", type: "", function: { name: "", arguments: "" } };
            tool.id = bounded(toolCall.id, MAX_ID) || tool.id;
            tool.type = bounded(toolCall.type, 32) || tool.type;
            tool.function.name = append(tool.function.name, toolCall.function?.name, 256);
            tool.function.arguments = append(tool.function.arguments, toolCall.function?.arguments, MAX_FIELD);
            toolCalls.set(index, tool);
            if (tool.id) toolCalls.set(`id:${tool.id}`, tool);
          }
        }
      },
      hasClaudeTokenLimitReason() {
        return sawClaudeMessageStart && sawClaudeMessageStop && claudeStopReason === CLAUDE_STOP.MAX_TOKENS;
      },
      finalize(finalUsage) {
        if (!sawAny) return undefined;
        if (isResponses) {
          const picked = completedResponse || response || {};
          const output = responseTools.size ? [...responseTools.values()] : responseText ? [{ type: "message", role: "assistant", content: [{ type: "output_text", text: responseText }] }] : [];
          return { providerResponse: { id: picked.id || `resp_${Date.now()}`, object: "response", model: picked.model || summaryModel || "unknown", output, usage: picked.usage ?? summaryUsage ?? null, status: picked.status || (completedResponse ? "completed" : "in_progress"), created_at: picked.created_at || Math.floor(Date.now() / 1000), metadata: {} } };
        }
        if (isClaude) {
          const contentBlocks = [...claudeBlocks.entries()].sort(([a], [b]) => a - b).flatMap(([, block]) => {
            if (block.type === "tool_use") {
              let input = {};
              try {
                if (block.inputJson) input = JSON.parse(block.inputJson);
              } catch {
                input = block.inputJson;
              }
              return [{ type: "tool_use", id: block.id, name: block.name, input }];
            }
            if (block.type === "thinking") return block.thinking ? [{ type: "thinking", thinking: block.thinking, ...(block.signature ? { signature: block.signature } : null) }] : [];
            return block.text ? [{ type: "text", text: block.text }] : [];
          });
          return { providerResponse: { id: claudeId || `msg_${Date.now()}`, type: "message", role: claudeRole, model: summaryModel || "claude", content: contentBlocks, stop_reason: claudeStopReason, ...(claudeStopSequence ? { stop_sequence: claudeStopSequence } : null), ...(summaryUsage ? { usage: summaryUsage } : null) } };
        }
        if (isGemini) return { providerResponse: { candidates: [{ index: 0, content: { role: geminiRole, parts: geminiParts }, finishReason: geminiFinishReason }], ...(summaryUsage ? { usageMetadata: summaryUsage } : null), modelVersion: summaryModel || "gemini" } };
        const message = {};
        if (content) message.content = content;
        if (reasoning.trim()) message.reasoning_content = reasoning.trim();
        if (toolCalls.size) message.tool_calls = [...new Set(toolCalls.values())];
        return { providerResponse: { object: "chat.completion", ...(summaryModel ? { model: summaryModel } : null), ...(summaryUsage || finalUsage ? { usage: summaryUsage || finalUsage } : null), choices: [{ finish_reason: finishReason, message }] } };
      }
    };
  })();

  let totalContentLength = 0;
  const contentChunks = [];
  const thinkingChunks = [];
  /** Append chunks without copying growing prefixes; join only at observable completion/snapshot boundaries. */
  const appendContent = (chunk) => contentChunks.push(chunk);
  const appendThinking = (chunk) => thinkingChunks.push(chunk);
  // Live and EOF Claude deltas must contribute to both the saved text and
  // fallback token estimate. Each parsed frame reaches this collector once.
  const accumulateClaudeText = (parsed) => {
    if (isString(parsed.delta?.text) && parsed.delta.text) {
      totalContentLength += parsed.delta.text.length;
      appendContent(parsed.delta.text);
    }
  };
  let hasSnapshotOutput = false;
  const getAccumulatedCompletion = () => ({
    ...(hasSnapshotOutput ? { hasSnapshotOutput: true } : null),
    content: contentChunks.join(""),
    thinking: thinkingChunks.join("")
  });
  let ttftAt = null;
  // Gateway-measured tok/s excluding TTFT (#12631 port). No-op until the first
  // token lands; generation-only duration is simply "now minus first token".
  const withTps = (usageObj) => attachTokensPerSecond(usageObj, ttftAt ? Date.now() - ttftAt : null);
  /** Tool-call frames are useful output even when providers omit usage and text. */
  let hadToolCalls = false;
  // Claude output seen so far; refreshes a provisional message_start count.
  let claudeOutputChars = 0;
  // Translators rebuild state.usage, so retain output receipt state separately.
  // Only project output back; translated input/cache accounting is a separate issue.
  let claudeUsage = null;
  const projectClaudeOutput = (currentUsage, final = false) => {
    if (!claudeUsage) return currentUsage;
    const outputUsage = final ? resolveProvisionalOutput(claudeUsage, claudeOutputChars) :
      refreshProvisionalOutput(claudeUsage, claudeOutputChars);
    if (final) claudeUsage = outputUsage;
    return {
      ...currentUsage,
      completion_tokens: outputUsage.completion_tokens,
      ...(currentUsage?.output_tokens !== undefined ? { output_tokens: outputUsage.completion_tokens } : null),
      ...(currentUsage?.total_tokens !== undefined ? { total_tokens: (currentUsage.prompt_tokens || 0) + outputUsage.completion_tokens } : null)
    };
  };
  // Names only, for a readable log label — a turn that only calls tools accumulates
  // no content and would otherwise log as "[Empty streaming response]", indistinguishable
  // from a truncated stream. Dedup keeps a chatty multi-call turn's label short.
  const toolCallNames = new Set();
  let sseLineCount = 0;
  let sseEmittedCount = 0;
  const eventTypeCounts = {};
  let onStreamCompleteFired = false; // guard so terminal-chunk completion + flush() both fire onStreamComplete only once
  let sawOpenAITokenLimit = false;
  const isOpenAITokenLimitFrame = (chunk) => targetFormat === FORMATS.OPENAI &&
    Array.isArray(chunk?.choices) && chunk.choices.some((choice) =>
      choice?.finish_reason === OPENAI_FINISH.LENGTH && isRecord(choice.delta));
  const recordCompletionData = (parsed, {
    summary = true, trackUsage = true, content = false, tokenLimit = isOpenAITokenLimitFrame(parsed)
  } = {}) => {
    if (summary) sawOpenAITokenLimit ||= tokenLimit;
    if (targetFormat === FORMATS.OPENAI_RESPONSES && (mode === STREAM_MODE.PASSTHROUGH || sourceFormat === FORMATS.OPENAI_RESPONSES) && hasResponsesSnapshotOutput(parsed)) hasSnapshotOutput = true;
    if (summary) providerSummary.ingest(parsed);
    const geminiParts = parsed.candidates?.[0]?.content?.parts || parsed.response?.candidates?.[0]?.content?.parts || [];
    const openaiToolCalls = parsed.choices?.some?.((choice) => choice?.delta?.tool_calls?.length > 0 || choice?.delta?.function_call);
    const claudeToolUseStart = parsed.type === "content_block_start" && parsed.content_block?.type === "tool_use";
    const responsesToolCall = parsed.item?.type === "function_call" || parsed.item?.type === "custom_tool_call";
    const geminiToolCall = geminiParts.some((part) => part?.functionCall);
    const finalMessageToolCalls = parsed.message?.tool_calls?.length > 0;
    hadToolCalls = hadToolCalls ||
    openaiToolCalls || claudeToolUseStart || responsesToolCall || geminiToolCall || finalMessageToolCalls;
    if (openaiToolCalls) {
      for (const choice of parsed.choices) {
        for (const call of choice?.delta?.tool_calls || []) {
          if (isString(call?.function?.name) && call.function.name) toolCallNames.add(call.function.name);
        }
        if (isString(choice?.delta?.function_call?.name) && choice.delta.function_call.name) {
          toolCallNames.add(choice.delta.function_call.name);
        }
      }
    }
    if (claudeToolUseStart && isString(parsed.content_block?.name) && parsed.content_block.name) {
      toolCallNames.add(parsed.content_block.name);
      if (summary) claudeOutputChars += parsed.content_block.name.length;
    }
    if (responsesToolCall && isString(parsed.item?.name) && parsed.item.name) {
      toolCallNames.add(parsed.item.name);
    }
    if (geminiToolCall) {
      for (const part of geminiParts) {
        if (isString(part?.functionCall?.name) && part.functionCall.name) toolCallNames.add(part.functionCall.name);
      }
    }
    if (finalMessageToolCalls) {
      for (const call of parsed.message.tool_calls) {
        if (isString(call?.function?.name) && call.function.name) toolCallNames.add(call.function.name);
      }
    }
    if (summary && parsed.type === "content_block_delta") {
      const delta = parsed.delta;
      const piece = [delta?.text, delta?.thinking, delta?.partial_json].find((value) => isString(value) && value);
      if (piece) claudeOutputChars += piece.length;
    }
    const extracted = extractUsage(parsed);
    if (summary && mode === STREAM_MODE.TRANSLATE && targetFormat === FORMATS.CLAUDE && extracted) {
      claudeUsage = mergeUsage(claudeUsage, extracted);
    }
    if (trackUsage && extracted) usage = mergeUsage(usage, extracted);
    if (!content) return extracted;

    if (!minimaxThinkingState) {
      for (const choice of parsed.choices || []) {
        const delta = choice?.delta;
        if (isString(delta?.content) && delta.content) {
          totalContentLength += delta.content.length;
          appendContent(delta.content);
        }
        const reasoning = extractReasoningText(delta);
        if (reasoning) {
          totalContentLength += reasoning.length;
          appendThinking(reasoning);
        }
      }
    }
    const geminiTextParts = parsed.candidates?.[0]?.content?.parts || parsed.response?.candidates?.[0]?.content?.parts || [];
    for (const part of geminiTextParts) {
      if (!isString(part?.text) || !part.text) continue;
      totalContentLength += part.text.length;
      if (part.thought === true) appendThinking(part.text);else
      appendContent(part.text);
    }
    return extracted;
  };

  // Track Responses API event framing for same-format passthrough (codex)
  let currentOpenAIResponsesEvent = null;
  let currentUpstreamEvent = null;
  let openAIResponsesTerminalSeen = false;
  let responsesLifecycleTerminalForwarded = false;
  let openAIResponsesDoneSent = false;
  // The executor asks upstream for stream_options.include_usage to bill the call. A Chat client
  // that did not ask must not get the extra usage-only chunk (strict parsers read choices[0]).
  const dropUnrequestedUsageChunk = body?.stream_options?.include_usage !== true &&
    providerBody?.stream_options?.include_usage === true &&
    (mode === STREAM_MODE.PASSTHROUGH ? targetFormat : sourceFormat) === FORMATS.OPENAI;
  const emitPendingUsageEstimate = (controller) => {
    if (!pendingUsageEstimate) return;
    pendingUsageEstimate = false;
    if (hasValidUsage(usage)) return;
    usage = estimateStreamUsage(totalContentLength, FORMATS.OPENAI);
    if (dropUnrequestedUsageChunk) return;
    const chunk = {
      id: usageChunkMeta.id,
      object: "chat.completion.chunk",
      created: usageChunkMeta.created ?? Math.floor(Date.now() / 1000),
      model: usageChunkMeta.model || model,
      choices: [],
      usage: filterUsageForFormat(addBufferToUsage(usage), FORMATS.OPENAI),
    };
    const output = `data: ${JSON.stringify(chunk)}\n\n`;
    reqLogger?.appendConvertedChunk?.(output);
    controller.enqueue(sharedEncoder.encode(output));
  };

  let streamDoneSent = false; // track duplicate [DONE] across transform + flush
  // A forwarded data line still waiting for the blank line that ends its frame.
  let dataFrameOpen = false;
  // OpenAI choices terminate independently. Suppress only repeated terminal
  // chunks for the same index; another choice may still finish later.
  const passthroughFinishedChoices = new Set();
  const normalizeOpenAIPassthroughChunk = (parsed) => {
    if (targetFormat !== FORMATS.OPENAI || !Array.isArray(parsed?.choices)) {
      return { changed: false, keep: true };
    }
    let changed = normalizeArrayContentChunk(parsed);
    for (const choice of parsed.choices) {
      const delta = choice?.delta;
      if (isString(delta?.reasoning) && delta.reasoning.trim() && !delta.reasoning_content) {
        delta.reasoning_content = delta.reasoning;
        changed = true;
      }
    }
    const choiceCount = parsed.choices.length;
    parsed.choices = parsed.choices.filter((choice, position) => {
      if (!choice?.finish_reason) return true;
      const index = Number.isInteger(choice.index) ? choice.index : position;
      if (passthroughFinishedChoices.has(index)) return false;
      passthroughFinishedChoices.add(index);
      return true;
    });
    changed = parsed.choices.length !== choiceCount || changed;
    return { changed, keep: choiceCount === 0 || parsed.choices.length > 0 || Boolean(parsed.usage) };
  };

  // An upstream gateway can hide its failure behind an HTTP 200 finish chunk
  // (native_finish_reason). With no output before it, that finish becomes an
  // in-band error, so the turn is not recorded as a blank success (upstream #3611).
  let openAIOutputSeen = false;
  const maskedGatewayErrorEnvelope = (parsed) => {
    if (targetFormat !== FORMATS.OPENAI || !Array.isArray(parsed?.choices)) return null;
    openAIOutputSeen ||= parsed.choices.some(choiceHasOutput);
    const reason = openAIOutputSeen ? null : classifyMaskedGatewayError(parsed);
    return reason ?
    { error: { message: `Upstream provider error: ${reason}`, type: "upstream_error", code: reason } } :
    null;
  };

  let claudeTerminalSeen = false;
  let upstreamErrorForwarded = false;
  // First in-stream error envelope (OpenAI/Anthropic `error`, Responses
  // `error` / `response.failed`), in both passthrough and translate mode. It
  // reaches onStreamComplete as `upstreamError` so a request-scoped refusal is
  // not read as an empty stream that cools the account down (OmniRoute #14585),
  // and so a stream that failed after HTTP 200 is recorded as an error, not a
  // success (upstream 9router #4332). The client bytes are not affected.
  let streamErrorPayload = null;
  const terminalBody = providerBody || body;
  const upstreamTerminal = createUpstreamTerminalTracker({
    format: targetFormat,
    onCoherentTerminal,
    deferSuccessCallback: true,
    expectedChoiceCount: terminalBody?.n,
    expectedCandidateCount: terminalBody?.candidate_count ??
    terminalBody?.candidateCount ??
    terminalBody?.generationConfig?.candidateCount ??
    terminalBody?.generation_config?.candidate_count
  });
  const hasTokenLimitTerminal = () => !streamErrorPayload && upstreamTerminal.outcome === "success" &&
    (sawOpenAITokenLimit || providerSummary.hasClaudeTokenLimitReason());
  const completionSummary = (usage) => {
    const summary = providerSummary.finalize(usage);
    return hasTokenLimitTerminal() ? { ...summary, hasTokenLimitTerminal: true } : summary;
  };
  const observeBufferedUpstream = (line, pendingEventName = null) => {
    if (line.startsWith("event:")) return sseLineEvent(line);
    const data = sseLineData(line);
    if (data === null && !line.startsWith("{")) return pendingEventName;
    const parsed = parseSSELine(line, targetFormat);
    if (parsed?.done) upstreamTerminal.observe({ rawDone: true, eventName: pendingEventName });else
    if (parsed) {
      upstreamTerminal.observe({ chunk: parsed, eventName: pendingEventName });
      if (
      targetFormat === FORMATS.CLAUDE &&
      parsed?.type === "message_stop" &&
      upstreamTerminal.outcome === "success")
      claudeTerminalSeen = true;
    } else
    if (line.startsWith("{") || data) upstreamTerminal.fail();
    return null;
  };

  // The compatibility parser is enabled only by exact provider transport/model
  // metadata. State is isolated by OpenAI choice index.
  const inlineThinkingStates = new Map();
  let inlineThinkingChunkMeta = null;

  const getInlineThinkingState = (choiceIndex) => {
    if (!inlineThinkingStates.has(choiceIndex)) {
      inlineThinkingStates.set(choiceIndex, {
        extractor: createThinkTagStreamExtractor(),
        bypass: false,
        reasoningSeen: false,
        reasoningEndsWithNewline: false,
        lastReasoningSource: null
      });
    }
    return inlineThinkingStates.get(choiceIndex);
  };

  const appendInlineThinkingReasoning = (choiceState, existing, addition) => {
    if (!isString(addition) || addition.length === 0) return existing;
    if (isString(existing) && existing.length > 0) {
      return appendReasoningText(existing, addition);
    }
    if (choiceState.reasoningSeen) {
      const separator = choiceState.reasoningEndsWithNewline || addition.startsWith("\n") ? "" : "\n";
      return `${existing || ""}${separator}${addition}`;
    }
    return appendReasoningText(existing, addition);
  };

  const trackInlineThinkingReasoning = (choiceState, value, source) => {
    if (!isString(value) || value.length === 0) return;
    choiceState.reasoningSeen = true;
    choiceState.reasoningEndsWithNewline = value.endsWith("\n");
    if (source) choiceState.lastReasoningSource = source;
  };

  const normalizeNativeReasoningAfterInline = (choiceState, value) => {
    if (!isString(value) || value.length === 0) return value;
    if (choiceState.lastReasoningSource !== "inline") return value;
    const separator = choiceState.reasoningEndsWithNewline || value.startsWith("\n") ? "" : "\n";
    return `${separator}${value}`;
  };

  const flushInlineThinkingStates = () => {
    if (!extractInlineThinking || inlineThinkingStates.size === 0) return "";
    const choices = [];
    for (const [index, choiceState] of inlineThinkingStates) {
      const pending = choiceState.extractor.flush();
      const delta = {};
      if (pending.content) {
        delta.content = pending.content;
        totalContentLength += pending.content.length;
        appendContent(pending.content);
      }
      if (pending.reasoning) {
        delta.reasoning_content = appendInlineThinkingReasoning(choiceState, undefined, pending.reasoning);
        trackInlineThinkingReasoning(choiceState, delta.reasoning_content, "inline");
        totalContentLength += delta.reasoning_content.length;
        appendThinking(delta.reasoning_content);
      }
      if (Object.keys(delta).length > 0) {
        choices.push({ index, delta, finish_reason: null });
      }
    }
    inlineThinkingStates.clear();
    if (choices.length === 0) return "";
    const chunk = {
      id: inlineThinkingChunkMeta?.id || `chatcmpl-${Date.now()}`,
      object: inlineThinkingChunkMeta?.object || "chat.completion.chunk",
      created: inlineThinkingChunkMeta?.created || Math.floor(Date.now() / 1000),
      model: inlineThinkingChunkMeta?.model || model || "unknown",
      choices
    };
    return `data: ${JSON.stringify(chunk)}\n\n`;
  };

  /**
   * Return partial accounting without closing the transform. Interrupted stream
   * finalizers use this when flush cannot run, preferring provider usage and
   * otherwise estimating from content already received.
   */
  // Replicate predictions do not consistently report token counts; leave them unknown.
  const getStreamSnapshot = () => {
    const currentUsage = mode === STREAM_MODE.PASSTHROUGH ? refreshProvisionalOutput(usage, claudeOutputChars) :
      projectClaudeOutput(state?.usage);
    const resolvedUsage = hasValidUsage(currentUsage) ? currentUsage :
    provider !== "replicate" && totalContentLength > 0 ?
    estimateStreamUsage(totalContentLength, mode === STREAM_MODE.PASSTHROUGH ? FORMATS.OPENAI : sourceFormat) :
    null;
    return {
      ...getAccumulatedCompletion(),
      usage: resolvedUsage,
      ttftAt
    };
  };

  let completionFlushTimer = null;
  let pendingClaudeFinish = null;
  let releasingClaudeFinish = false;
  let translatedStreamFinalized = false;
  const isMatchingClaudeUsageTrailer = (finish, receipt) =>
    Boolean(receipt && !receipt.done &&
      (!finish.id || !receipt.id || receipt.id === finish.id) &&
      (!receipt.choices || receipt.choices.length === 0) &&
      hasValidUsage(receipt.usage));
  const clearCompletionFlushTimer = () => {
    clearTimeout(completionFlushTimer);
    completionFlushTimer = null;
  };
  let measuredChatUsage = null;
  // Clients commonly cancel immediately after response.completed, so EOF is
  // too late for accounting and the completion callback on this path.
  const finalizeTranslatedStream = () => {
    clearCompletionFlushTimer();
    if (translatedStreamFinalized) return;
    translatedStreamFinalized = true;
    state.usage = projectClaudeOutput(state?.usage, true);
    if (provider !== "replicate" && !hasValidUsage(state?.usage) && totalContentLength > 0) {
      state.usage = mergeUsage(state.usage, estimateStreamUsage(totalContentLength, sourceFormat));
    }
    // Direct Chat→Claude client projection clamps cache reads. Accounting must
    // use the separate provider receipt, not reconstruct input from that split.
    const accountingUsage = measuredChatUsage || state?.usage;
    if (hasValidUsage(accountingUsage)) {
      logUsage(state.provider || targetFormat, accountingUsage, model, connectionId, apiKey);
    } else {
      runtime.appendRequestLog({ model, provider, connectionId, tokens: null, status: "200 OK" }).catch(() => {});
    }
    if (onStreamComplete && !onStreamCompleteFired) {
      onStreamCompleteFired = true;
      onStreamComplete({
        ...getAccumulatedCompletion(),
        ...(hadToolCalls ? { hadToolCalls: true } : null),
        ...(toolCallNames.size ? { toolCallNames: [...toolCallNames] } : null),
        ...(streamErrorPayload ? { upstreamError: streamErrorPayload } : null)
      }, accountingUsage, ttftAt, completionSummary(state?.usage));
    }
  };

  // A gateway-estimated usage (Cursor's executor estimate, #2615) is recorded
  // raw. A Chat stream translated to Responses carries it into the terminal
  // event without passing the finish-chunk projection, so add the client
  // margin to a copy here, exactly once. Provider-reported usage is unchanged.
  const RESPONSES_USAGE_TERMINALS = new Set(["response.completed", "response.incomplete", "response.failed"]);
  const projectResponsesTerminalMargin = (item) => {
    if (sourceFormat !== FORMATS.OPENAI_RESPONSES || targetFormat !== FORMATS.OPENAI) return item;
    if (state?.usage?.estimated !== true || !RESPONSES_USAGE_TERMINALS.has(item?.event)) return item;
    const usage = item.data?.response?.usage;
    if (!usage || !isObject(usage)) return item;
    return {
      ...item,
      data: { ...item.data, response: { ...item.data.response, usage: addBufferToUsage(usage, provider) } }
    };
  };

  // A wire [DONE] closes the opportunity for trailing usage, even when the
  // upstream keeps the transport open. Do not wait for EOF to complete Codex.
  const flushPendingResponsesCompletion = (controller) => {
    if (targetFormat !== FORMATS.OPENAI || sourceFormat !== FORMATS.OPENAI_RESPONSES ||
        !state?.awaitingTrailingUsage || state.completedSent) return;
    const completed = translateResponse(targetFormat, sourceFormat, null, state);
    for (let item of completed || []) {
      if (item == null) continue;
      item = projectResponsesTerminalMargin(item);
      const output = formatSSE(item, sourceFormat);
      reqLogger?.appendConvertedChunk?.(output);
      controller.enqueue(sharedEncoder.encode(output));
      sseEmittedCount++;
    }
    finalizeTranslatedStream();
  };

  // Candidates are held only until payload, another field, or the size limit
  // proves they must follow the ordinary stream path. Empty candidates are
  // discarded at their frame boundary (or at EOF).
  const selectKeepaliveLines = (lines, eof = false) => {
    if (!filterProviderKeepalive) return lines;
    const selected = [];
    for (const line of lines) {
      const trimmed = line.trim();
      const frameStart = keepaliveFrameStart;
      keepaliveFrameStart = !trimmed;
      if (!keepaliveCandidate.length && frameStart && isProviderKeepaliveEvent(line.replace(/\r$/, ""))) {
        keepaliveCandidate.push(line);
        keepaliveCandidateSize = line.length + 1;
      } else if (keepaliveCandidate.length) {
        keepaliveCandidate.push(line);
        keepaliveCandidateSize += line.length + 1;
        if (!trimmed) {
          keepaliveCandidate = [];
          keepaliveCandidateSize = 0;
        } else if (!/^data: ?$/.test(line.replace(/\r$/, "")) || keepaliveCandidateSize >= 65536) {
          selected.push(...keepaliveCandidate);
          keepaliveCandidate = [];
          keepaliveCandidateSize = 0;
        }
      } else {
        selected.push(line);
      }
    }
    if (eof) {
      keepaliveCandidate = [];
      keepaliveCandidateSize = 0;
    }
    return selected;
  };

  // Lines of a frame whose JSON spans several `data:` lines, held until the
  // frame ends. Only a line that fails to parse on its own starts a hold.
  let splitData = null;
  // Held lines being processed again as they were; they must not be held twice.
  let replayLines = 0;
  const holdSplitData = (line) => {splitData = { lines: [line], size: line.length };};

  // One per-request context for the streamStages modules. Read-only values are
  // copied in once; every value a stage reassigns is bound to this request's own
  // variable through an accessor, so a stage reads and assigns it through `ctx`
  // and the helpers defined here keep observing the same per-request value.
  const ctx = {
    mode, targetFormat, sourceFormat, provider, reqLogger, toolNameMap, claudeCloaked,
    model, connectionId, body, providerBody, apiKey, nativeGemini, runtime, onStreamComplete,
    errorSecrets, filterEmptyOpenAIFrames, responsesPassthrough, filterProviderKeepalive,
    backfillResponsesOutput, responsesReplay, minimaxThinkingState, extractInlineThinking,
    sanitizeMinimaxThinking, omitStreamReasoning, dropUnrequestedUsageChunk, openedToolCalls,
    passthroughFinishedChoices, inlineThinkingStates, toolCallNames, state, upstreamTerminal
  };
  const bind = (name, read, write) => {
    Object.defineProperty(ctx, name, { enumerable: true, configurable: true, get: read, set: write });
  };
  bind("buffer", () => buffer, (value) => { buffer = value; });
  bind("pendingSSEFields", () => pendingSSEFields, (value) => { pendingSSEFields = value; });
  bind("sseFrameHasData", () => sseFrameHasData, (value) => { sseFrameHasData = value; });
  bind("sseFrameHasComment", () => sseFrameHasComment, (value) => { sseFrameHasComment = value; });
  bind("keepaliveCandidate", () => keepaliveCandidate, (value) => { keepaliveCandidate = value; });
  bind("keepaliveFrameStart", () => keepaliveFrameStart, (value) => { keepaliveFrameStart = value; });
  bind("usage", () => usage, (value) => { usage = value; });
  bind("pendingUsageEstimate", () => pendingUsageEstimate, (value) => { pendingUsageEstimate = value; });
  bind("usageChunkMeta", () => usageChunkMeta, (value) => { usageChunkMeta = value; });
  bind("totalContentLength", () => totalContentLength, (value) => { totalContentLength = value; });
  bind("ttftAt", () => ttftAt, (value) => { ttftAt = value; });
  bind("hadToolCalls", () => hadToolCalls, (value) => { hadToolCalls = value; });
  bind("claudeOutputChars", () => claudeOutputChars, (value) => { claudeOutputChars = value; });
  bind("sseEmittedCount", () => sseEmittedCount, (value) => { sseEmittedCount = value; });
  bind("onStreamCompleteFired", () => onStreamCompleteFired, (value) => { onStreamCompleteFired = value; });
  bind("currentOpenAIResponsesEvent", () => currentOpenAIResponsesEvent, (value) => { currentOpenAIResponsesEvent = value; });
  bind("currentUpstreamEvent", () => currentUpstreamEvent, (value) => { currentUpstreamEvent = value; });
  bind("openAIResponsesTerminalSeen", () => openAIResponsesTerminalSeen, (value) => { openAIResponsesTerminalSeen = value; });
  bind("responsesLifecycleTerminalForwarded", () => responsesLifecycleTerminalForwarded, (value) => { responsesLifecycleTerminalForwarded = value; });
  bind("openAIResponsesDoneSent", () => openAIResponsesDoneSent, (value) => { openAIResponsesDoneSent = value; });
  bind("streamDoneSent", () => streamDoneSent, (value) => { streamDoneSent = value; });
  bind("dataFrameOpen", () => dataFrameOpen, (value) => { dataFrameOpen = value; });
  bind("openAIOutputSeen", () => openAIOutputSeen, (value) => { openAIOutputSeen = value; });
  bind("claudeTerminalSeen", () => claudeTerminalSeen, (value) => { claudeTerminalSeen = value; });
  bind("upstreamErrorForwarded", () => upstreamErrorForwarded, (value) => { upstreamErrorForwarded = value; });
  bind("streamErrorPayload", () => streamErrorPayload, (value) => { streamErrorPayload = value; });
  bind("inlineThinkingChunkMeta", () => inlineThinkingChunkMeta, (value) => { inlineThinkingChunkMeta = value; });
  bind("completionFlushTimer", () => completionFlushTimer, (value) => { completionFlushTimer = value; });
  bind("pendingClaudeFinish", () => pendingClaudeFinish, (value) => { pendingClaudeFinish = value; });
  bind("releasingClaudeFinish", () => releasingClaudeFinish, (value) => { releasingClaudeFinish = value; });
  bind("measuredChatUsage", () => measuredChatUsage, (value) => { measuredChatUsage = value; });

  // Per-request helpers the stages call back into.
  Object.assign(ctx, {
    recordCompletionData, getAccumulatedCompletion, appendContent, appendThinking,
    accumulateClaudeText, estimateStreamUsage, withTps, completionSummary, projectClaudeOutput,
    finalizeTranslatedStream, flushPendingResponsesCompletion, projectResponsesTerminalMargin,
    observeBufferedUpstream, holdSplitData, selectKeepaliveLines, emitPendingUsageEstimate,
    flushInlineThinkingStates, getInlineThinkingState, appendInlineThinkingReasoning,
    trackInlineThinkingReasoning, normalizeNativeReasoningAfterInline, maskedGatewayErrorEnvelope,
    normalizeOpenAIPassthroughChunk, isOpenAITokenLimitFrame, clearCompletionFlushTimer
  });
  const processLines = (lines, controller) => {
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
        const line = lines[lineIndex];
        const trimmed = line.trim();
        // The synthetic Claude finish line is never part of an upstream frame.
        const mayHold = !releasingClaudeFinish && replayLines === 0;
        if (!releasingClaudeFinish && replayLines > 0) replayLines--;

        if (splitData && !releasingClaudeFinish) {
          if (trimmed && sseLineData(trimmed) !== "[DONE]" && splitData.size <= MAX_PENDING_SSE_LINE_BYTES) {
            splitData.lines.push(line);
            splitData.size += line.length;
            continue;
          }
          const held = splitData.lines;
          splitData = null;
          const joined = joinSplitData(held);
          if (!joined) replayLines = held.length;
          const released = joined ? [...joined.others, joined.line] : held;
          lines = [...lines.slice(0, lineIndex), ...released, ...lines.slice(lineIndex)];
          lineIndex--;
          continue;
        }

        const hasPendingData = pendingClaudeFinish && parseSseFrame(line).data.trim().length > 0;
        const receipt = hasPendingData ? parseSSELine(trimmed, targetFormat) : null;
        // Comments, metadata, and empty/whitespace data heartbeats cannot release
        // the finish before its usage trailer.
        // A usage trailer split over data lines is awaited until it is joined.
        if (hasPendingData && (receipt || !startsSplitData(trimmed))) {
          const finish = pendingClaudeFinish;
          pendingClaudeFinish = null;
          clearCompletionFlushTimer();
          if (isMatchingClaudeUsageTrailer(finish, receipt)) {
            finish.usage = receipt.usage;
          }
          releasingClaudeFinish = true;
          try { processLines([`data: ${JSON.stringify(finish)}`], controller); } finally { releasingClaudeFinish = false; }
        }

        if (isDebugEnabled && trimmed) {
          sseLineCount++;
          if (trimmed.startsWith("event:")) {
            const evt = sseLineEvent(trimmed) || "";
            eventTypeCounts[evt] = (eventTypeCounts[evt] || 0) + 1;
          }
        }

        // SSE event labels are part of the upstream terminal contract. Keep the
        // next label in every mode/format so event/payload contradictions cannot
        // be hidden by passthrough normalization.
        if (trimmed.startsWith("event:")) {
          currentUpstreamEvent = sseLineEvent(trimmed);
          if (mode === STREAM_MODE.TRANSLATE && targetFormat === FORMATS.OPENAI_RESPONSES) {
            currentOpenAIResponsesEvent = currentUpstreamEvent;
          } else if (responsesPassthrough) {
            // Hold the label until its frame is known to be forwarded: a replayed
            // frame has to lose its label too, or the client sees an event
            // label whose payload was dropped.
            if (pendingSSEFields.length + line.length < 65536) pendingSSEFields += line + "\n";
            continue;
          }
        }

        // Passthrough mode: normalize and forward
        if (mode === STREAM_MODE.PASSTHROUGH) {
          processPassthroughLine(ctx, line, trimmed, mayHold, controller);
          continue;
        }

        // Translate mode
        processTranslateLine(ctx, line, trimmed, mayHold, lines, lineIndex, controller);
      }
  };
  // The stages re-enter this request's own line processor.
  ctx.processLines = processLines;

  const transformStream = new TransformStream({
    transform(chunk, controller) {
      if (!ttftAt) ttftAt = Date.now();
      const nextPendingLineBytes = advancePendingSseLineBytes(pendingLineBytes, chunk);
      if (nextPendingLineBytes === null) {
        buffer = "";
        clearCompletionFlushTimer();
        upstreamTerminal.fail();
        const error = new Error("Upstream SSE line exceeded the size limit");
        error.code = "invalid_sse_payload";
        throw error;
      }
      pendingLineBytes = nextPendingLineBytes;
      const text = decoder.decode(chunk, { stream: true });
      const heldCR = buffer.endsWith("\r");
      buffer += text;
      reqLogger?.appendProviderChunk?.(text);

      // Lines end at LF, CRLF or CR. A CR closing this read waits for the next
      // one, which may start with its LF. Only the new text is searched.
      const lastCR = text.length > 1 ? text.lastIndexOf("\r", text.length - 2) : -1;
      const lastEnd = Math.max(text.lastIndexOf("\n"), lastCR);
      const offset = buffer.length - text.length;
      let splitAt = -1;
      if (lastEnd >= 0) splitAt = offset + lastEnd;else
      if (heldCR && text) splitAt = offset - 1;
      let lines = [];
      if (splitAt >= 0) {
        const complete = buffer.slice(0, splitAt + 1);
        // A CRLF line keeps its CR, so forwarded lines keep their bytes.
        lines = complete.split(complete.includes("\r") ? /\r(?!\n)|\n/ : "\n");
        lines.pop();
        const endedAtCR = buffer[splitAt] === "\r";
        buffer = buffer.slice(splitAt + 1);
        // The byte cap above only resets at LF.
        if (endedAtCR) pendingLineBytes = sharedEncoder.encode(buffer).byteLength;
      }

      processLines(selectKeepaliveLines(lines), controller);
    },

    flush(controller) {
      clearCompletionFlushTimer();
      const evtSummary = Object.entries(eventTypeCounts).map(([k, v]) => `${k}=${v}`).join(",") || "none";
      dbg("SSE", `flush | provider=${provider} | model=${model} | recvLines=${sseLineCount} | emitted=${sseEmittedCount} | events=[${evtSummary}]`);
      try {
        const remaining = decoder.decode();
        if (remaining) buffer += remaining;

        // A held CR with nothing before it is the final frame's blank line.
        if (buffer === "\r") {
          buffer = "";
          processLines(selectKeepaliveLines([""]), controller);
        }
        // The stream ended inside a split frame, with or without a final newline.
        if (splitData) {
          const held = splitData.lines;
          splitData = null;
          const tailData = sseLineData(buffer.trim());
          const takesTail = tailData !== null && tailData !== "[DONE]";
          const joined = joinSplitData(takesTail ? [...held, buffer] : held);
          if (!joined) {
            replayLines = held.length;
            processLines(held, controller);
          } else if (takesTail) {
            processLines(joined.others, controller);
            buffer = joined.line;
          } else {
            processLines([...joined.others, joined.line], controller);
          }
        }

        if (pendingClaudeFinish) {
          const finish = pendingClaudeFinish;
          pendingClaudeFinish = null;
          const receipt = buffer.trim() && parseSSELine(buffer.trim(), targetFormat);
          if (isMatchingClaudeUsageTrailer(finish, receipt)) finish.usage = receipt.usage;
          releasingClaudeFinish = true;
          try { processLines([`data: ${JSON.stringify(finish)}`], controller); } finally { releasingClaudeFinish = false; }
        }

        if (mode === STREAM_MODE.PASSTHROUGH) {
          flushPassthroughStream(ctx, controller);
          return;
        }

        flushTranslateStream(ctx, controller);
      } catch (error) {
        console.log("Error in flush:", error);
        // A native Claude stream without message_stop is truncated, not a
        // successful response. Propagate that failure to the HTTP pipeline.
        if (mode === STREAM_MODE.PASSTHROUGH && targetFormat === FORMATS.CLAUDE) {
          throw error;
        }
        // A refused buffer (retained-size budget) must not end as a clean stream.
        if (error?.code === "invalid_sse_payload") throw error;
      } finally {
        upstreamTerminal.finalize();
      }
    }
  });
  transformStream.getStreamSnapshot = getStreamSnapshot;
  transformStream.hasTokenLimitTerminal = hasTokenLimitTerminal;
  // Keep interruption snapshots stable; terminal classification also needs
  // tool and error state that is not part of the accounting snapshot contract.
  transformStream.getEmptyStreamSnapshot = () => ({
    ...getStreamSnapshot(),
    hadToolCalls,
    hasTokenLimitTerminal: hasTokenLimitTerminal(),
    upstreamError: streamErrorPayload
  });
  return transformStream;
}

function assertFactoryOptions(options, factoryName) {
  // Only a non-null plain object passes: primitives, arrays and class instances
  // (an old positional call's first argument) all carry another prototype.
  const proto = options === null || options === undefined ? undefined : Object.getPrototypeOf(options);
  if (proto !== Object.prototype && proto !== null) {
    throw new TypeError(`${factoryName} expects one options object`);
  }
}

/**
 * Translate-mode wrapper around {@link createSSEStream}. Takes one options
 * object: `{ targetFormat, sourceFormat, provider, reqLogger, toolNameMap, model,
 * connectionId, body, onStreamComplete, apiKey, claudeClassifierCompat,
 * onCoherentTerminal, providerBody, credentials, claudeCloaked, nativeGemini,
 * runtime }`. `runtime` is required (see `options.runtime`). The factory sets
 * `mode`; a caller-supplied `mode` is ignored. A non-object argument throws a
 * TypeError.
 * @param {object} options
 */
export function createSSETransformStreamWithLogger(options) {
  assertFactoryOptions(options, "createSSETransformStreamWithLogger");
  const { targetFormat, sourceFormat, provider = null, reqLogger = null, toolNameMap = null, model = null, connectionId = null, body = null, onStreamComplete = null, apiKey = null, claudeClassifierCompat = "off", onCoherentTerminal = null, providerBody = null, credentials = null, claudeCloaked = false, nativeGemini = false, runtime } = options;
  return createSSEStream({
    mode: STREAM_MODE.TRANSLATE,
    targetFormat,
    sourceFormat,
    provider,
    reqLogger,
    toolNameMap,
    model,
    connectionId,
    body,
    onStreamComplete,
    onCoherentTerminal,
    providerBody,
    apiKey,
    claudeClassifierCompat,
    credentials,
    claudeCloaked,
    nativeGemini,
    runtime
  });
}

/**
 * Passthrough-mode wrapper around {@link createSSEStream}. Takes one options
 * object: `{ provider, reqLogger, toolNameMap, model, connectionId, body,
 * onStreamComplete, apiKey, targetFormat, onCoherentTerminal, providerBody,
 * claudeCloaked, credentials, runtime }`. `runtime` is required (see
 * `options.runtime`). The factory sets `mode`; a caller-supplied `mode` is
 * ignored. A non-object argument throws a TypeError.
 * @param {object} options
 */
export function createPassthroughStreamWithLogger(options) {
  assertFactoryOptions(options, "createPassthroughStreamWithLogger");
  const { provider = null, reqLogger = null, toolNameMap = null, model = null, connectionId = null, body = null, onStreamComplete = null, apiKey = null, targetFormat = null, onCoherentTerminal = null, providerBody = null, claudeCloaked = false, credentials = null, runtime } = options;
  return createSSEStream({
    mode: STREAM_MODE.PASSTHROUGH,
    targetFormat,
    provider,
    reqLogger,
    toolNameMap,
    model,
    connectionId,
    body,
    onStreamComplete,
    onCoherentTerminal,
    providerBody,
    apiKey,
    claudeCloaked,
    // Selected/refreshed credential values redacted from the PUBLIC error envelope.
    credentials,
    runtime
  });
}
