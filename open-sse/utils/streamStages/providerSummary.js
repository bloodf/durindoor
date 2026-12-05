// Per-stream provider summary accumulator for createSSEStream. Each call owns
// its own bounded accumulators; nothing here is shared across streams, acquires
// resources, or adds error handling beyond the existing local JSON fallbacks.

import { FORMATS } from "../../translator/formats.js";
import { mergeUsage } from "../usageTracking.js";
import { extractReasoningText } from "../../translator/concerns/reasoning.js";
import { CLAUDE_STOP } from "../../translator/schema/finishReasons.js";
import { isBoolean, isNumber, isObject, isString } from "../typeChecks.js";
import { STREAM_MODE } from "./shared.js";

/**
 * Keep a compact completion view while chunks flow. Unlike retained request
 * diagnostics, this sees terminal metadata even when callers cap raw events.
 *
 * Synchronous and side-effect free: create one per stream. Text, tool, part and
 * usage-field accumulators are bounded; tool_use input JSON that fails to parse
 * falls back to the raw bounded string.
 *
 * @param {object} options
 * @param {string} options.mode - STREAM_MODE of the stream
 * @param {string} options.targetFormat - Stream target format
 * @param {string} [options.sourceFormat] - Stream source format
 * @param {string|null} [options.model] - Requested model, used until a chunk names one
 * @returns {{
 *   ingest: function(object): void,
 *   hasClaudeTokenLimitReason: function(): boolean,
 *   finalize: function(object=): ({providerResponse: object}|undefined)
 * }} `ingest` takes one parsed provider chunk; `hasClaudeTokenLimitReason` is true
 *   only after a Claude message_start (with a content array) and message_stop with
 *   stop_reason max_tokens; `finalize(finalUsage)` returns undefined when no chunk
 *   was ingested, else `{providerResponse}` in the summarized format (finalUsage is
 *   only the OpenAI Chat fallback when chunks carried no usage).
 */
export function createProviderSummary({ mode, targetFormat, sourceFormat, model }) {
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
}
