import { DEFAULT_THINKING_AG_SIGNATURE } from "../../config/defaultThinkingSignature.js";
import { getGeminiThoughtSignatureSync, getProvenThoughtSignatureSync } from "../../services/thoughtSignatureStore.js";
import { isObject, isString } from "../../utils/typeChecks.js";
import {
  DEFAULT_SAFETY_SETTINGS,
  convertOpenAIContentToParts,
  extractTextContent,
  tryParseJSON,
  sanitizeFunctionResponseResult,
  cleanJSONSchemaForAntigravity,
  buildGeminiToolParameters,
  applyGemini4RequestRules } from "../formats/gemini.js";
import { createGeminiToolNameAliaser } from "./toolCall.js";
import { decodeToolCallId } from "./signatureTransport.js";
import { ROLE, GEMINI_ROLE, OPENAI_BLOCK } from "../schema/index.js";

const BILLING_LINE_RE = /^x-anthropic-billing-header:[^\n]*(?:\r?\n)?/i;

/**
 * Drop Claude Code's `x-anthropic-billing-header:` line from a system message. It rotates every
 * turn, so it breaks the prompt prefix cache, and it means nothing to Gemini. Only that leading
 * line goes; every other client text is untouched. Each text part is stripped on its own because
 * extractTextContent joins parts without a separator.
 */
function stripBillingLine(content) {
  if (isString(content)) return content.replace(BILLING_LINE_RE, "");
  if (!Array.isArray(content)) return content;
  return content.map((part) => isObject(part) && isString(part.text) ? { ...part, text: part.text.replace(BILLING_LINE_RE, "") } : part);
}

/** Own-key map: OpenAI Chat string tool_choice → Gemini FunctionCallingConfig.mode. */
const OPENAI_TOOL_CHOICE_TO_GEMINI_MODE = new Map([
  ["auto", "AUTO"],
  ["none", "NONE"],
  ["required", "ANY"],
]);

/**
 * Keep Gemini history legal by isolating function responses and ensuring a
 * terminal user turn. Ported from decolua/9router#3055.
 */
export function normalizeGeminiContents(contents) {
  const out = [];
  for (const c of contents || []) {
    if (!c?.role || !Array.isArray(c.parts) || c.parts.length === 0) continue;
    const last = out.at(-1);
    if (last?.role === c.role) {
      const lastHasFunctionResponse = last.parts.some((part) => part?.functionResponse);
      const currentHasFunctionResponse = c.parts.some((part) => part?.functionResponse);
      const lastHasText = last.parts.some((part) => part?.text);
      const currentHasText = c.parts.some((part) => part?.text);

      if (
      c.role === GEMINI_ROLE.USER && (
      lastHasFunctionResponse && currentHasText || lastHasText && currentHasFunctionResponse))
      {
        out.push({ ...c, parts: [...c.parts] });
      } else {
        last.parts.push(...c.parts);
      }
    } else {
      out.push({ ...c, parts: [...c.parts] });
    }
  }

  if (out.at(-1)?.role === GEMINI_ROLE.MODEL) {
    const functionCalls = out.at(-1).parts.filter((part) => part?.functionCall);
    out.push({
      role: GEMINI_ROLE.USER,
      parts: functionCalls.length > 0 ?
      functionCalls.map(({ functionCall }) => ({
        functionResponse: {
          ...(functionCall.id ? { id: functionCall.id } : null),
          name: functionCall.name,
          response: { result: "No response provided" }
        }
      })) :
      [{ text: "Continue" }]
    });
  }

  // Gemini requires a mixed user turn to end in a function response.
  return out.map((content) => content.role === GEMINI_ROLE.USER && content.parts.some((part) => part?.functionResponse) ? {
    ...content,
    parts: [...content.parts.filter((part) => !part?.functionResponse), ...content.parts.filter((part) => part?.functionResponse)]
  } : content);
}

// Reserve caller-supplied ids, including future ones, in both Gemini converters (#4532).
export function createGeminiCallIdAllocator(rawIds) {
  const reservedIds = new Set(rawIds);
  const allocatedIds = new Set();
  const nextSuffix = new Map();
  return (rawId) => {
    if (!rawId) return rawId;
    let suffix = nextSuffix.get(rawId) || 0;
    let uniqueId = suffix === 0 ? rawId : `${rawId}_${suffix}`;
    while (allocatedIds.has(uniqueId) || (suffix > 0 && reservedIds.has(uniqueId))) {
      uniqueId = `${rawId}_${++suffix}`;
    }
    allocatedIds.add(uniqueId);
    nextSuffix.set(rawId, suffix + 1);
    return uniqueId;
  };
}

/** Put a tool result under exactly one `result` key; an existing envelope passes through (upstream #5529). */
export function wrapFunctionResult(value) {
  return isObject(value) && !Array.isArray(value) && value?.result !== undefined ? value : { result: value };
}

/**
 * Core OpenAI→Gemini request translator (base for all Gemini variants).
 *
 * Gemma 4 on the Gemini API rejects replayed synthetic thought parts and
 * `thoughtSignature` on `functionCall` history parts (generic INVALID_ARGUMENT),
 * so for `gemma-4*` models we drop `reasoning_content` replay and omit the
 * synthetic thought signature from tool-call history. Other Gemini models keep
 * both for Antigravity/Gemini replay.
 * decolua/9router#3055 also treats an explicitly empty tool result as present;
 * Gemini must receive its functionResponse instead of dropping it as falsy.
 * Multiple system messages append separate parts in source order, preserving
 * their text without trimming or inserting separators. A lone system message
 * retains the existing user-turn fallback used by Gemini variants.
 *
 * @param {string} model - Target Gemini model id.
 * @param {object} body - OpenAI-shaped request body.
 * @param {boolean} stream - Whether the caller requested streaming.
 * @param {string} [signature] - Synthetic thought signature to attach to replayed tool calls.
 * @param {string|null} [sessionId] - Client session id used to namespace the thoughtSignature store lookup.
 * @returns {object} Gemini-shaped generateContent request.
 */
export function openaiToGeminiBase(model, body, stream, signature = DEFAULT_THINKING_AG_SIGNATURE, sessionId = null, signatureScope = null) {
  const { alias: sanitizeToolName, aliases: toolNameMap } = createGeminiToolNameAliaser();

  const isGemma4 = isString(model) && /gemma-4/i.test(model);
  const result = {
    model: model,
    contents: [],
    generationConfig: {},
    safetySettings: DEFAULT_SAFETY_SETTINGS
  };

  // Generation config
  if (body.temperature !== undefined) {
    result.generationConfig.temperature = body.temperature;
  }
  if (body.top_p !== undefined) {
    result.generationConfig.topP = body.top_p;
  }
  if (body.top_k !== undefined) {
    result.generationConfig.topK = body.top_k;
  }
  if (body.max_tokens !== undefined) {
    result.generationConfig.maxOutputTokens = body.max_tokens;
  }


  // Build tool_call_id -> name map. Keyed on a per-occurrence unique id
  // (decolua/9router#4274) so a call id reused across turns doesn't clobber
  // an earlier turn's function name.
  const tcID2Name = {};
  const callIds = new Map();
  const allocateCallId = createGeminiCallIdAllocator((Array.isArray(body.messages) ? body.messages : []).flatMap((msg) =>
    msg.role === ROLE.ASSISTANT && Array.isArray(msg.tool_calls) ?
    msg.tool_calls.filter((tc) => tc.type === OPENAI_BLOCK.FUNCTION && tc.id)
      .map((tc) => decodeToolCallId(tc.id).id) : []
  ));
  if (body.messages && Array.isArray(body.messages)) {
    for (const msg of body.messages) {
      if (msg.role === ROLE.ASSISTANT && msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          if (tc.type === OPENAI_BLOCK.FUNCTION && tc.id) {
            // Decode signature-transport ids (#676) so name/response maps key
            // on the raw upstream id; plain ids decode to themselves.
            const rawId = decodeToolCallId(tc.id).id;
            const ids = callIds.get(rawId) || [];
            const uniqueId = allocateCallId(rawId);
            ids.push(uniqueId);
            callIds.set(rawId, ids);
            if (tc.function?.name) tcID2Name[uniqueId] = tc.function.name;
          }
        }
      }
    }
  }

  // Reuse allocated ids so each occurrence keeps its own response.
  const toolResponses = {};
  const responseOccurrences = new Map();
  if (body.messages && Array.isArray(body.messages)) {
    for (const msg of body.messages) {
      if (msg.role === ROLE.TOOL && msg.tool_call_id) {
        const rawId = decodeToolCallId(msg.tool_call_id).id;
        const count = responseOccurrences.get(rawId) || 0;
        responseOccurrences.set(rawId, count + 1);
        const uniqueId = callIds.get(rawId)?.[count];
        if (uniqueId !== undefined) {
          // Gemini consumes result text rather than the internal bridge error flag.
          toolResponses[uniqueId] = msg.is_error === true
            ? `[Tool error]\n${isString(msg.content) ? msg.content : Array.isArray(msg.content) ? extractTextContent(msg.content) : JSON.stringify(msg.content) ?? ""}`
            : msg.content;
        }
      }
    }
  }

  // Same disambiguation applied while walking the conversation below so the
  // n-th occurrence of a call id lines up with the n-th cached name/response.
  const callIdOccurrences = new Map();

  // Convert messages
  if (body.messages && Array.isArray(body.messages)) {
    for (let i = 0; i < body.messages.length; i++) {
      const msg = body.messages[i];
      // "developer" is the OpenAI o-series/AI SDK name for a system instruction.
      const role = msg.role === ROLE.DEVELOPER ? ROLE.SYSTEM : msg.role;
      const content = msg.content;

      if (role === ROLE.SYSTEM && body.messages.length > 1) {
        const rawText = isString(content) ? content : extractTextContent(content);
        const stripped = stripBillingLine(content);
        const systemText = isString(stripped) ? stripped : extractTextContent(stripped);
        // A system message that was only the billing line leaves no empty part behind.
        if (systemText === "" && rawText !== "") continue;
        result.systemInstruction ??= { role: GEMINI_ROLE.USER, parts: [] };
        result.systemInstruction.parts.push({ text: systemText });
      } else if (role === ROLE.USER || role === ROLE.SYSTEM && body.messages.length === 1) {
        const parts = convertOpenAIContentToParts(content);
        if (parts.length > 0) {
          result.contents.push({ role: GEMINI_ROLE.USER, parts });
        }
      } else if (role === ROLE.ASSISTANT) {
        const parts = [];

        // Thinking/reasoning → thought part with signature.
        // Gemma 4 rejects replayed synthetic thought parts in multi-turn history.
        if (msg.reasoning_content && !isGemma4) {
          parts.push({
            thought: true,
            text: msg.reasoning_content
          });
          parts.push({
            thoughtSignature: signature,
            text: ""
          });
        }

        if (content) {
          const text = isString(content) ? content : extractTextContent(content);
          if (isString(text) && text.trim() !== "") {
            parts.push({ text });
          }
        }

        if (msg.tool_calls && Array.isArray(msg.tool_calls)) {
          const toolCallIds = [];
          for (const tc of msg.tool_calls) {
            if (tc.type !== OPENAI_BLOCK.FUNCTION) continue;

            const args = tryParseJSON(tc.function?.arguments || "{}");
            // Recover the raw upstream call id and any provider-issued thought
            // signature carried in the transport id (#676, upstream #3645).
            const decoded = decodeToolCallId(tc.id);
            // Session-namespaced store replay (upstream c08efdbe): a signature
            // persisted for this exact call id wins over the synthetic default.
            const cachedSig = decoded.id ? (signatureScope ? getProvenThoughtSignatureSync(decoded.id, signatureScope) : getGeminiThoughtSignatureSync(decoded.id, sessionId, model)) : null;
            // Disambiguate a call id reused across turns (decolua/9router#4274):
            // Gemini requires strict 1:1 functionCall/functionResponse pairing,
            // so repeated ids reuse the collision-free allocation made above.
            let uniqueId = decoded.id;
            if (decoded.id) {
              const count = callIdOccurrences.get(decoded.id) || 0;
              callIdOccurrences.set(decoded.id, count + 1);
              uniqueId = callIds.get(decoded.id)?.[count];
            }
            const functionCallPart = {
              functionCall: {
                id: uniqueId,
                name: sanitizeToolName(tc.function.name),
                args: args
              }
            };
            // Replay the provider-issued signature when one was preserved
            // (transport id first, then the persisted store); otherwise keep
            // the synthetic default. Gemma 4 on Gemini API rejects signatures
            // on functionCall history parts with a generic INVALID_ARGUMENT,
            // so it gets neither.
            if (decoded.signature) {
              functionCallPart.thoughtSignature = decoded.signature;
            } else if (cachedSig) {
              functionCallPart.thoughtSignature = cachedSig;
            } else if (!isGemma4) {
              functionCallPart.thoughtSignature = signature;
            }
            parts.push(functionCallPart);
            toolCallIds.push(uniqueId);
          }

          if (parts.length > 0) {
            result.contents.push({ role: GEMINI_ROLE.MODEL, parts });
          }

          // Check if there are actual tool responses in the next messages
          const hasActualResponses = toolCallIds.some((fid) => toolResponses[fid] !== undefined);

          if (hasActualResponses) {
            const toolParts = [];
            for (const fid of toolCallIds) {
              if (toolResponses[fid] === undefined) continue;

              let name = tcID2Name[fid];
              if (!name) {
                // Generated ids encode the name: `name_<ts>_<idx>` (current) or
                // `name-<ts>-<idx>` (legacy). Foreign ids (toolu_..., upstream
                // functionCall.id) don't — fall back to the id itself, as before.
                const m = fid.match(/^(.+?)[-_]\d{10,}[-_]\d+$/);
                name = m ? m[1] : fid;
              }

              let resp = toolResponses[fid];
              // Inline tool-result media (base64 images, audio, files) stays a Gemini media part:
              // as JSON inside the result text the model could not read it. What is left (text,
              // remote image URLs) remains the result; all-text leftovers join into one string.
              if (Array.isArray(resp)) {
                const inlineParts = resp.map((item) => convertOpenAIContentToParts([item]).filter((part) => part.inlineData));
                if (inlineParts.some((found) => found.length > 0)) {
                  toolParts.push(...inlineParts.flat());
                  const rest = resp.filter((_, index) => inlineParts[index].length === 0);
                  resp = rest.every((item) => item?.type === OPENAI_BLOCK.TEXT && isString(item.text)) ?
                  rest.map((item) => item.text).join("\n") :
                  rest;
                }
              }
              toolParts.push({
                functionResponse: {
                  id: fid,
                  name: sanitizeToolName(name),
                  response: wrapFunctionResult(sanitizeFunctionResponseResult(tryParseJSON(resp)) ?? resp)
                }
              });
            }
            if (toolParts.length > 0) {
              result.contents.push({ role: GEMINI_ROLE.USER, parts: toolParts });
            }
          }
        } else if (parts.length > 0) {
          result.contents.push({ role: GEMINI_ROLE.MODEL, parts });
        }
      }
    }
  }

  // Convert tools
  if (body.tools && Array.isArray(body.tools) && body.tools.length > 0) {
    const functionDeclarations = [];
    for (const t of body.tools) {
      // Check if already in Anthropic/Claude format (no type field, direct name/description/input_schema)
      if (t.name && t.input_schema) {
        const cleanedSchema = buildGeminiToolParameters(t.input_schema, t.name);
        functionDeclarations.push({
          name: sanitizeToolName(t.name),
          description: t.description || "",
          parameters: cleanedSchema
        });
      }
      // OpenAI format
      else if (t.type === OPENAI_BLOCK.FUNCTION && t.function) {
        const fn = t.function;
        const cleanedSchema = buildGeminiToolParameters(fn.parameters, fn.name);
        functionDeclarations.push({
          name: sanitizeToolName(fn.name),
          description: fn.description || "",
          parameters: cleanedSchema
        });
      }
    }

    if (functionDeclarations.length > 0) {
      result.tools = [{ functionDeclarations }];
    }
  }
  const hasFunctionDeclarations = result.tools?.[0]?.functionDeclarations?.length > 0;
  // OpenAI Chat string tool_choice → Gemini FunctionCallingConfig.mode (#1328 / #1339).
  // auto→AUTO, none→NONE, required→ANY. Named {type:function} stays ANY + allowedFunctionNames.
  // Map lookup avoids prototype keys (e.g. "toString") resolving to non-mode values.
  // Only emit mode when declarations exist — Gemini rejects ANY/AUTO with an empty tools list.
  if (isString(body.tool_choice)) {
    const mode = OPENAI_TOOL_CHOICE_TO_GEMINI_MODE.get(body.tool_choice);
    if (mode && hasFunctionDeclarations) result.toolConfig = { functionCallingConfig: { mode } };
  } else if (body.tool_choice?.type === OPENAI_BLOCK.FUNCTION && body.tool_choice.function?.name) {
    result.toolConfig = { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [sanitizeToolName(body.tool_choice.function.name)] } };
  }
  if (toolNameMap.size) result._toolNameMap = toolNameMap;

  const responseSchema = body.response_format?.json_schema?.schema;
  if (body.response_format?.type === "json_schema" &&
    (!hasFunctionDeclarations || /^gemini-3(?:[.-]|$)/i.test(model))) {
    result.generationConfig.responseMimeType = "application/json";
    result.generationConfig.responseSchema = cleanJSONSchemaForAntigravity(
      structuredClone(responseSchema),
      { preserveNullable: true, structuredOutput: true }
    );
  }

  result.contents = normalizeGeminiContents(result.contents);
  return applyGemini4RequestRules(result, model);
}

// OpenAI -> Gemini (standard API)
export function openaiToGeminiRequest(model, body, stream, credentials = null) {
  return openaiToGeminiBase(model, body, stream, DEFAULT_THINKING_AG_SIGNATURE, credentials?._clientSessionId);
}

function omitGemma4ThinkingConfig(model, body) {
  if (model.startsWith("gemma-4")) delete body.generationConfig?.thinkingConfig;
  return body;
}
openaiToGeminiRequest.finalize = omitGemma4ThinkingConfig;
