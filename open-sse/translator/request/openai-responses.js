/**
 * Translator: OpenAI Responses API → OpenAI Chat Completions
 * 
 * Responses API uses: { input: [...], instructions: "..." }
 * Chat API uses: { messages: [...] }
 */
import { CLAUDE_THINKING_PREFIX, decodeClaudeThinking } from "../concerns/claudeThinkingEnvelope.js";
import { register } from "../registry.js";
import { FORMATS } from "../formats.js";
import {
  normalizeResponsesInputForChat,
  coerceResponsesArguments,
  coerceResponsesOutput,
  repairMissingResponsesCallIds,
  buildDeclaredToolTypes,
  resolveDeclaredCustom,
} from "../formats/responsesApi.js";
import { ROLE, OPENAI_BLOCK, RESPONSES_ITEM, CLAUDE_BLOCK, CLAUDE_NATIVE_TOOLS, VALID_OPENAI_CONTENT_TYPES, RESPONSES_INCLUDE, RESPONSES_INCLUDE_ENTRIES } from "../schema/index.js";
import { normalizeResponsesImageReplay } from "../concerns/responsesImageReplay.js";
import { parseDataUri } from "../concerns/image.js";
import { collapseTextParts } from "../concerns/message.js";
import { isValidClaudeSignature } from "../../utils/claudeSignature.js";
import { fixMissingToolResponses } from "../concerns/toolCall.js";
import { normalizeToolSchema, normalizeToolParameters, sanitizeToolSchemaParameters } from "../concerns/toolSchema.js";

import { isBoolean, isObject, isString } from "../../../src/shared/utils/typeChecks.js";

// Helpers own stateless conversions; entry points retain ordered request/turn orchestration.
import { collectKnownCallIds, stripOrphanedToolOutputs, restoreContinuationToolCalls, pairHistoricalToolCalls, lowerCustomToolHistory } from "./openai-responses/history.js";
import { MAX_TOOL_NAME_LEN, normalizeResponsesToolName, isPlainToolChoiceObject, convertChatToolChoiceToResponses, withBooleanStrict, lowerCustomTool, qualifyNamespacedName, qualifyNamespacedChoice } from "./openai-responses/tools.js";
import { splitToolOutputImages, responsesContentToOpenAI, chatPartToResponses, boundToolOutputImages } from "./openai-responses/media.js";
import { extractInstructionsText, chatCustomToolInput, buildResponsesCallIdMap, normalizeResponsesOutputLimit, ensureResponsesInputOrContinuity } from "./openai-responses/conversion.js";
export { MAX_TOOL_OUTPUT_IMAGES, MAX_TOOL_OUTPUT_IMAGE_BYTES, boundToolOutputImages } from "./openai-responses/media.js";

// Responses API enforces max 64 chars on call_id (#393) — clamping lives in
// clampResponsesCallId (formats/responsesApi.js), standardized upstream in #3819.

/** Convert Responses to Chat after ordered history repair, preserving turn-local thinking state. */
export function openaiResponsesToOpenAIRequest(model, body, stream, credentials, translationContext = null) {
  if (!body.input) return body;

  const result = { ...body };
  result.messages = [];

  // Convert instructions to system message
  if (body.instructions) {
    result.messages.push({ role: ROLE.SYSTEM, content: body.instructions });
  }

  // Group items by conversation turn
  let currentAssistantMsg = null;
  let pendingToolResults = [];
  let pendingReasoning = "";
  let pendingClaudeThinking = [];
  let pendingEnvelope = null;
  let thinkingOrigin = null;
  // True once this pending assistant turn absorbed a Responses `message` item.
  // A tool-only turn (function_call first) followed by a later assistant
  // message is a new turn (#1335); trailing text after a message-opened turn
  // stays same-turn (Codex text → tool → more text).
  let assistantOpenedByMessage = false;
  // call_ids skipped at FUNCTION_CALL time (nameless, #444) never get a
  // tool_calls entry. Their function_call_output must be dropped too, or the
  // "tool" message that follows references a tool_call_id that does not
  // exist in the assistant turn — OpenAI-shaped APIs reject that pairing.
  // Also holds call_ids abandoned when a tool-only turn is closed by a later
  // assistant message before any output arrived (#1335).
  const skippedCallIds = new Set();

  // A blank content value carries no text worth keeping: null/undefined, an
  // empty or whitespace-only string, or a part array that is empty or holds
  // only whitespace-only text parts (Responses text always arrives as a part
  // array, e.g. `[{type:"output_text", text:""}]`, never a bare "").
  const isBlankContent = (content) => {
    if (content == null) return true;
    if (isString(content)) return content.trim() === "";
    if (Array.isArray(content)) {
      return content.every((part) => part?.type === OPENAI_BLOCK.TEXT && !(part.text || "").trim());
    }
    return false;
  };

  // Responses can split visible assistant text across more than one
  // `message` item on the same turn (e.g. text, then a tool call, then more
  // text). Append instead of keeping only the first non-null content.
  const appendAssistantContent = (msg, content) => {
    // A blank incoming content carries nothing to add — appending it as a
    // blank text part would join into a stray leading/trailing "\n".
    if (isBlankContent(content)) return;
    // A blank existing content (including a part array of all-empty text
    // parts) has nothing to preserve — replace it outright rather than
    // wrapping it as a blank text part and joining.
    if (isBlankContent(msg.content)) {
      msg.content = content;
      return;
    }
    const existing = Array.isArray(msg.content) ? msg.content : [{ type: OPENAI_BLOCK.TEXT, text: msg.content }];
    const incoming = Array.isArray(content) ? content : [{ type: OPENAI_BLOCK.TEXT, text: content }];
    msg.content = [...existing, ...incoming];
  };

  // Repair items whose `call_id` was dropped by the client BEFORE the orphan
  // strip below: pairing an id-less function_call_output with the oldest
  // unanswered function_call keeps a legitimate tool result instead of the
  // strip pass discarding it as an orphan.
  let repairedItems = repairMissingResponsesCallIds(lowerCustomToolHistory(normalizeResponsesInputForChat(body.input)));
  if (translationContext?.targetFormat === FORMATS.CLAUDE && Array.isArray(repairedItems)) {
    const known = collectKnownCallIds(repairedItems);
    repairedItems = repairedItems.map((item) => {
      if (item?.type !== RESPONSES_ITEM.FUNCTION_CALL_OUTPUT || known.has(item.call_id)) return item;
      const raw = Array.isArray(item.output) ? item.output : [{ type: RESPONSES_ITEM.INPUT_TEXT, text: isString(item.output) ? item.output : JSON.stringify(item.output ?? "") }];
      const content = [];
      let droppedCache = null;
      for (const part of raw) {
        let converted = responsesContentToOpenAI(part);
        const cache = part?.cache_control?.type === "ephemeral" ? part.cache_control : null;
        if (converted?.type === OPENAI_BLOCK.TEXT && !converted.text?.trim()) {
          if (content.length && cache && !content.at(-1).cache_control) content[content.length - 1] = { ...content.at(-1), cache_control: cache };
          else if (!content.length && cache) droppedCache = cache;
          continue;
        }
        if (cache && converted) converted = { ...converted, cache_control: cache };
        if (converted) content.push(converted);
      }
      if (!content.length) content.push({ type: OPENAI_BLOCK.TEXT, text: "Tool result was empty.", ...(droppedCache && { cache_control: droppedCache }) });
      if (!content.at(-1).cache_control && item.cache_control?.type === "ephemeral") content[content.length - 1] = { ...content.at(-1), cache_control: item.cache_control };
      return { type: RESPONSES_ITEM.MESSAGE, role: ROLE.USER, content };
    });
  }
  // Only during real translation: direct callers (Headroom) convert back to
  // Responses, where a placeholder call would duplicate the stored one.
  // Claude targets already kept these results as user content above.
  const translatesContinuation = isString(body.previous_response_id) && body.previous_response_id !== "" &&
    translationContext !== null && translationContext.targetFormat !== FORMATS.CLAUDE;
  const inputItems = stripOrphanedToolOutputs(translatesContinuation ? restoreContinuationToolCalls(repairedItems) : repairedItems);
  if (!inputItems) return body;

  // Declared tool types (custom vs function) on this request, hoisted above
  // the item loop below so coerceResponsesArguments can tell a custom tool's
  // raw body apart from an ordinary function's malformed JSON, and never
  // freeform-wrap a name like "apply_patch" that this request declares as an
  // ordinary function (upstream #4208 review, round 2).
  // Responses Lite can declare tools in input additional_tools envelopes (#5378).
  const responseTools = [
    ...(Array.isArray(body.tools) ? body.tools : []),
    ...(Array.isArray(body.input) ? body.input.flatMap((item) => item?.type === "additional_tools" && Array.isArray(item.tools) ? item.tools : []) : [])
  ];
  const declaredToolTypes = buildDeclaredToolTypes(responseTools);

  // Extract reasoning text from summary[].text or encrypted_content fallback
  const extractReasoningText = (item) => {
    if (Array.isArray(item.summary)) {
      const txt = item.summary.map((s) => s?.text || "").filter(Boolean).join("\n");
      if (txt) return txt;
    }
    if (Array.isArray(item.content)) {
      const txt = item.content.map((c) => c?.text || "").filter(Boolean).join("\n");
      if (txt) return txt;
    }
    return "";
  };

  // Responses splits one assistant turn into a message item plus separate
  // function_call items; Chat Completions models that as a SINGLE assistant
  // message carrying content + tool_calls + reasoning_content. Emitting them as
  // two consecutive assistant messages makes thinking-mode upstreams reject the
  // whole request as soon as tools are declared. Reasoning is attached at flush
  // time (not at creation) so a reasoning item that arrives after the message
  // item — Codex emits the message first — still lands on the turn it belongs to.
  const flushAssistant = () => {
    if (!currentAssistantMsg) return;
    if (pendingReasoning) {
      currentAssistantMsg.reasoning_content = pendingReasoning;
      pendingReasoning = "";
    }
    if (pendingEnvelope && currentAssistantMsg.tool_calls?.length) {
      currentAssistantMsg._responsesClaudeThinking = pendingEnvelope;
      delete currentAssistantMsg.reasoning_content;
    }
    pendingEnvelope = null;
    if (pendingClaudeThinking.length && !currentAssistantMsg._responsesClaudeThinking) {
      currentAssistantMsg._responsesClaudeThinking = pendingClaudeThinking;
    }
    pendingClaudeThinking = [];
    thinkingOrigin = null;
    if (!currentAssistantMsg.tool_calls?.length) delete currentAssistantMsg.tool_calls;
    // A text-only content array (no tool calls survived, or every call was
    // nameless) must ship as a string. filterToOpenAIFormat only collapses
    // array content (and drops non-whitelisted parts like refusal/input_file)
    // for messages WITHOUT tool_calls, and a real tool_calls array skips that
    // pass entirely, so both steps run here instead.
    if (Array.isArray(currentAssistantMsg.content)) {
      const whitelisted = currentAssistantMsg.content.filter((part) => VALID_OPENAI_CONTENT_TYPES.includes(part?.type));
      currentAssistantMsg.content = collapseTextParts(whitelisted);
      // collapseTextParts([]) returns [] as-is (its guard requires length > 0),
      // so an empty-after-filter array survives as `{content:[]}` next to
      // tool_calls. Normalize it to null here so the check below treats it
      // the same as a turn that never got any content.
      if (Array.isArray(currentAssistantMsg.content) && currentAssistantMsg.content.length === 0) {
        currentAssistantMsg.content = null;
      }
    }
    // A turn whose tool calls were all skipped (nameless, #444) is left with no
    // content and no tool_calls. Pushing it would send `{role:"assistant",
    // content:null}`, which OpenAI-shaped APIs reject just like the empty
    // tool_calls array this replaces. Keep it only if reasoning still rides on it,
    // and normalize content to "" in that case, since content:null is still rejected.
    if (currentAssistantMsg.content == null && !currentAssistantMsg.tool_calls) {
      if (!currentAssistantMsg.reasoning_content) {
        currentAssistantMsg = null;
        assistantOpenedByMessage = false;
        return;
      }
      currentAssistantMsg.content = "";
    }
    result.messages.push(currentAssistantMsg);
    currentAssistantMsg = null;
    assistantOpenedByMessage = false;
  };

  // Images lifted out of tool outputs wait here until the run of tool
  // messages ends, so a user message never splits parallel tool results.
  let pendingToolImages = [];
  const toolImageGroups = [];
  const flushToolImages = () => {
    const message = { role: ROLE.USER, content: pendingToolImages.map((e) => e.part) };
    toolImageGroups.push({ message, entries: pendingToolImages });
    result.messages.push(message);
    pendingToolImages = [];
  };

  for (const item of inputItems) {
    // Determine item type - Droid CLI sends role-based items without 'type' field
    // Fallback: if no type but has role property, treat as message
    const itemType = item.type || (item.role ? RESPONSES_ITEM.MESSAGE : null);

    if (pendingToolImages.length > 0 && itemType !== RESPONSES_ITEM.FUNCTION_CALL_OUTPUT && itemType !== RESPONSES_ITEM.REASONING) {
      flushToolImages();
    }

    if (itemType === RESPONSES_ITEM.MESSAGE) {
      // Convert content: input_text → text, output_text → text, input_image → image_url
      const content = Array.isArray(item.content) ?
      item.content.map(responsesContentToOpenAI) :
      item.content;

      // Assistant content joins the pending turn instead of starting a second
      // assistant message (see flushAssistant above) — except a tool-only turn
      // that never opened with a message: a later assistant message is a new
      // turn. Flush the tool-only assistant (keep its tool_calls) so a later
      // function_call_output can still pair by call id (#1335 CTO review).
      if (item.role === ROLE.ASSISTANT) {
        if (currentAssistantMsg) {
          const openToolCalls = currentAssistantMsg.tool_calls;
          if (Array.isArray(openToolCalls) && openToolCalls.length > 0 && !assistantOpenedByMessage) {
            flushAssistant();
            currentAssistantMsg = { role: ROLE.ASSISTANT, content, tool_calls: [] };
            assistantOpenedByMessage = true;
          } else {
            appendAssistantContent(currentAssistantMsg, content);
            assistantOpenedByMessage = true;
          }
        } else {
          currentAssistantMsg = { role: ROLE.ASSISTANT, content, tool_calls: [] };
          assistantOpenedByMessage = true;
        }
        continue;
      }

      // Flush any pending assistant message with tool calls
      flushAssistant();
      // Flush pending tool results
      if (pendingToolResults.length > 0) {
        for (const tr of pendingToolResults) {
          result.messages.push(tr);
        }
        pendingToolResults = [];
      }
      pendingReasoning = "";
      pendingClaudeThinking = [];
      pendingEnvelope = null;
      thinkingOrigin = null;
      result.messages.push({ role: item.role, content });
    } else
    if (itemType === RESPONSES_ITEM.FUNCTION_CALL) {
      // Start or append to assistant message with tool_calls
      if (!currentAssistantMsg) {
        currentAssistantMsg = {
          role: ROLE.ASSISTANT,
          content: null,
          tool_calls: []
        };
        assistantOpenedByMessage = false;
      }
      // Skip items with empty/missing name — Codex/OpenAI reject nameless tool calls (#444)
      if (!item.name || !isString(item.name) || item.name.trim() === "") {
        // A live tool_calls entry already claims this call_id (an earlier
        // NAMED call used it) — that call is real, so its output must still
        // ship. Only mark the id skipped when nothing real answers it.
        const hasLiveToolCall = currentAssistantMsg.tool_calls?.some((tc) => tc.id === item.call_id);
        if (isString(item.call_id) && !hasLiveToolCall) skippedCallIds.add(item.call_id);
        continue;
      }
      // A named call reusing a call_id an earlier nameless call skipped is a
      // real tool call now — un-skip the id so its function_call_output is
      // not dropped as if it still answered the discarded call.
      skippedCallIds.delete(item.call_id);
      // Replayed namespace calls carry `{ name, namespace }`; re-qualify them so history
      // matches the expanded `{namespace}.{subtool}` declaration (and its alias).
      // Qualify first so both the pushed name AND the declaration lookup use
      // the same dotted `{namespace}.{subtool}` name (#940 + #4208 review,
      // round 6) — otherwise a namespaced custom tool's declaration (keyed on
      // the qualified name in declaredToolTypes) would miss on the bare name.
      const qualifiedName = qualifyNamespacedName(item);
      currentAssistantMsg.tool_calls.push({
        id: item.call_id,
        type: OPENAI_BLOCK.FUNCTION,
        function: {
          name: qualifiedName,
          // Codex replays raw streamed args verbatim; non-JSON strings (partial
          // fragments / freeform text) must be coerced or upstream rejects the
          // chat/completions body with "function.arguments must be valid JSON".
          // A declared custom tool's raw body is preserved as JSON instead of
          // dropped, and a name this request declares as a function (even
          // "apply_patch") is never freeform-wrapped (declaredToolTypes above).
          arguments: coerceResponsesArguments(item.arguments, qualifiedName, resolveDeclaredCustom(declaredToolTypes, qualifiedName))
        }
      });
    } else
    if (itemType === RESPONSES_ITEM.FUNCTION_CALL_OUTPUT) {
      // Flush assistant message first (if any) BEFORE the skip check below —
      // a skipped output must still close out the turn it belongs to, or the
      // next assistant message merges onto this one across the turn boundary
      // that its (dropped) function_call_output was supposed to mark.
      flushAssistant();
      // The call this output answers was skipped (nameless, #444) and never
      // became a tool_calls entry — drop the output too rather than emit an
      // orphaned "tool" message with no matching tool_call_id.
      if (skippedCallIds.has(item.call_id)) continue;
      // Flush any pending tool results first
      if (pendingToolResults.length > 0) {
        for (const tr of pendingToolResults) {
          result.messages.push(tr);
        }
        pendingToolResults = [];
      }
      // Add tool result immediately; its images follow in a user message
      const { content, images } = splitToolOutputImages(item.output);
      // Claude requires a tool result's cache marker on the outer block.
      const partCache = Array.isArray(item.output) ? item.output.findLast((part) => part?.cache_control?.type === "ephemeral")?.cache_control : null;
      const cache = partCache || (item.cache_control?.type === "ephemeral" ? item.cache_control : null);
      result.messages.push({ role: ROLE.TOOL, tool_call_id: item.call_id, content, ...(cache && { cache_control: cache }) });
      pendingToolImages.push(...images.map((part) => ({ part, callId: item.call_id })));
    } else
    if (itemType === RESPONSES_ITEM.REASONING) {
      // Buffer reasoning text; attached to next assistant message/function_call
      const restored = translationContext?.targetFormat === FORMATS.CLAUDE ? decodeClaudeThinking(item.encrypted_content, model) : null;
      if (restored) pendingEnvelope = restored;
      const txt = extractReasoningText(item);
      if (txt) pendingReasoning = pendingReasoning ? `${pendingReasoning}\n${txt}` : txt;
      if (translationContext?.targetFormat === FORMATS.CLAUDE && isString(item.encrypted_content) && !item.encrypted_content.startsWith(CLAUDE_THINKING_PREFIX) && isValidClaudeSignature(item.encrypted_content)) {
        const match = isString(item.id) ? /^rs_(.+)_(\d+)$/.exec(item.id) : null;
        const origin = match && Number.isSafeInteger(Number(match[2])) ? { id: match[1], index: Number(match[2]) } : null;
        const block = { type: CLAUDE_BLOCK.THINKING, thinking: txt, signature: item.encrypted_content.split("#").at(-1).trim() };
        if (origin && thinkingOrigin && origin.id === thinkingOrigin.id && origin.index === thinkingOrigin.index) {
          pendingClaudeThinking[pendingClaudeThinking.length - 1] = block;
        } else {
          if (!origin || !thinkingOrigin || origin.id !== thinkingOrigin.id || origin.index < thinkingOrigin.index) pendingClaudeThinking = [];
          pendingClaudeThinking.push(block);
        }
        thinkingOrigin = origin;
      }
      continue;
    }
  }

  // Flush remaining
  flushAssistant();
  if (pendingToolImages.length > 0) flushToolImages();
  boundToolOutputImages(toolImageGroups);
  if (pendingToolResults.length > 0) {
    for (const tr of pendingToolResults) {
      result.messages.push(tr);
    }
  }

  // Upstreams reject messages:[]. Skipped replay items (blank-id custom calls and their outputs)
  // can leave nothing, so keep the placeholder the empty-input path uses (OmniRoute #20243).
  if (result.messages.length === 0 && Array.isArray(body.input) && body.input.length > 0) {
    result.messages = [{ role: ROLE.USER, content: "..." }];
  }

  // Convert tools format.
  // Responses API supports "hosted" tools (e.g. { type: "request_user_input" }) that carry no
  // explicit `name` field and cannot be represented as Chat Completions function declarations.
  // Filter them out to avoid sending nameless functionDeclarations to downstream providers
  // such as Gemini, which strictly validates function names.
  /**
   * Preserve custom-tool identity across Chat Completions lowering so buffered
   * response routes can restore Responses semantics (upstream PR #3373).
   * (declaredToolTypes collected earlier, above the item loop.)
   */
  if (responseTools.length) {
    result.tools = responseTools.
    flatMap((tool) => {
      // Already in Chat Completions format: { type: "function", function: { name, ... } }.
      // Validate its schema too so a Chat-shaped tool cannot skip #1334 checks.
      if (tool.function) {
        if (tool.function.parameters === undefined) return tool;
        return { ...tool, function: { ...tool.function, parameters: sanitizeToolSchemaParameters(tool.function.parameters, tool.function.name) } };
      }
      // Responses namespace tools have no Chat equivalent. Expand each declared
      // subtool; response state keeps the namespace for the reverse projection.
      // Dotted names stay dotted here: translateRequest aliases the OpenAI intermediate
      // for every target, and the response side restores via toolNameMap.
      if (tool.type === "namespace" && Array.isArray(tool.tools)) {
        const namespace = isString(tool.name) ? tool.name : "";
        return tool.tools.
        filter((subtool) => isString(subtool?.name) && subtool.name.trim() !== "").
        map((subtool) => {
          const name = namespace ? `${namespace}.${subtool.name}` : subtool.name;
          const description = String(subtool.description || tool.description || "");
          if (subtool.type === "custom") return lowerCustomTool(subtool, name, description);
          return {
            type: OPENAI_BLOCK.FUNCTION,
            function: withBooleanStrict({
              name,
              description,
              parameters: normalizeToolParameters(sanitizeToolSchemaParameters(subtool.parameters, name))
            }, subtool)
          };
        });
      }
      // Responses API custom (freeform) tool: { type: "custom", name, description }.
      if (tool.type === "custom" && isString(tool.name) && tool.name.trim() !== "") {
        return lowerCustomTool(tool, tool.name, tool.description);
      }
      // Responses API function tool: { type: "function", name, description, parameters }
      // Only convert when a non-empty name is present; skip hosted tools without one.
      // Responses clients get the same schema validation/coercion as Chat clients (#1334).
      const name = tool.name;
      if (!name || !isString(name) || name.trim() === "") return null;
      return {
        type: OPENAI_BLOCK.FUNCTION,
        function: withBooleanStrict({
          name,
          description: String(tool.description || ""),
          parameters: normalizeToolParameters(sanitizeToolSchemaParameters(tool.parameters, name))
        }, tool)
      };
    }).
    filter(Boolean);
  }
  const customToolNames = [...declaredToolTypes].filter(([, type]) => type === "custom").map(([name]) => name);
  if (customToolNames.length > 0) result._customToolNames = customToolNames;

  // Cleanup Responses API specific fields
  // Translate Responses structured output to the Chat Completions shape.
  // `text` itself is Responses-only and never belongs on a Chat body.
  const format = result.text?.format;
  if (format?.type === "json_schema") {
    const { type, ...schema } = format;
    result.response_format = { type, json_schema: schema };
  } else if (format?.type === "json_object") {
    result.response_format = { type: "json_object" };
  }
  delete result.text;

  // Map Responses-only max_output_tokens to Chat max_tokens (avoid leaking unknown field upstream)
  if (result.max_output_tokens !== undefined) {
    if (result.max_tokens === undefined) result.max_tokens = result.max_output_tokens;
    delete result.max_output_tokens;
  }


  if (result.tool_choice && isObject(result.tool_choice)) {
    const choice = qualifyNamespacedChoice(result.tool_choice);
    // Responses names forced functions at the top level; Chat uses function.name.
    // Qualify before lowering so second-hop choice aliasing matches declarations.
    if (choice.type === OPENAI_BLOCK.FUNCTION && isString(choice.name) && choice.name.trim()) {
      const { name, ...rest } = choice;
      result.tool_choice = { ...rest, function: { name } };
    } else {
      result.tool_choice = choice;
    }
  }

  delete result.input;
  delete result.instructions;
  delete result.include;
  delete result.store;
  delete result.reasoning;
  // OpenAI-specific Responses API fields not supported by third-party providers (#2311)
  delete result.client_metadata;
  delete result.background;
  delete result.truncation;
  // Codex compaction config and stored prompt templates have no Chat equivalent.
  delete result.context_management;
  delete result.prompt;

  // Relocate late function_call_output items next to their owning tool-call
  // turn by call id, and synthesize only for ids with no real output anywhere
  // in this request (#1335 CTO review).
  fixMissingToolResponses(result);

  return result;
}

/**
 * Convert OpenAI Chat Completions to OpenAI Responses API format.
 * Generic Responses transports preserve the caller's stream mode here so
 * non-streaming clients can receive JSON from native /responses endpoints.
 * Callers that always parse /responses as SSE, such as GitHub escalation,
 * must pass stream=true explicitly.
 */
export function openaiToOpenAIResponsesRequest(model, body, stream, credentials) {
  if (body.input) {
    const cleanInput = stripOrphanedToolOutputs(normalizeResponsesImageReplay(body.input));
    const result = cleanInput === body.input ? { ...body, model, stream } : { ...body, input: cleanInput, model, stream };
    return ensureResponsesInputOrContinuity(normalizeResponsesOutputLimit(body, result));
  }

  const result = {
    model,
    input: [],
    stream,
    store: false
  };

  // Collect all non-empty system/developer message texts in order for instructions (#2184)
  const instructionParts = [];
  const messages = body.messages || [];
  const responsesCallId = buildResponsesCallIdMap(messages);

  // Declared tool types on this Chat Completions body, hoisted above the
  // message loop so coerceResponsesArguments never freeform-wraps a name
  // this request declares as an ordinary function (upstream #4208 review,
  // round 2), and so calls to a declared Chat custom tool
  // (`{type:"custom", custom:{name}}`) replay as custom_tool_call (#1344).
  const declaredToolTypes = buildDeclaredToolTypes(body.tools);
  // Call ids replayed as custom_tool_call; their tool results become
  // custom_tool_call_output so Responses pairs them.
  const customCallIds = new Set();

  for (const msg of messages) {
    if (msg.role === ROLE.SYSTEM || msg.role === ROLE.DEVELOPER) {
      // Join all non-empty instruction-bearing messages with "\n" in order (#2184).
      // OpenAI recommends role="developer" for GPT-5/Codex as the system-level prompt.
      const text = extractInstructionsText(msg.content);
      if (text) instructionParts.push(text);
      continue; // Skip instruction messages in input
    }

    // Convert user/assistant messages to input items
    if (msg.role === ROLE.USER || msg.role === ROLE.ASSISTANT) {
      // Chat `reasoning_content` is NOT replayed as a Responses `reasoning`
      // item. The Responses protocol only accepts a reasoning item the server
      // issued: `ResponseReasoningItem.id` is required, and continuity for
      // store=false backends rides on that same item's `encrypted_content` —
      // never on a summary string. A client-built item is therefore invalid
      // (OmniRoute #231: client-side ids caused 400 Invalid Request), and this
      // fork never fabricates a server-generated id. Native Responses history
      // keeps its own reasoning items through the `body.input` path above.
      const contentType = msg.role === ROLE.USER ? RESPONSES_ITEM.INPUT_TEXT : RESPONSES_ITEM.OUTPUT_TEXT;
      const content = isString(msg.content) ?
      [{ type: contentType, text: msg.content }] :
      Array.isArray(msg.content) ?
      msg.content.map((c) => chatPartToResponses(c, contentType)) :
      [];

      // Only push a message block if content is non-empty.
      // Assistant messages with only tool_calls have content: null — skip the
      // message block in that case; the tool_calls are pushed separately below.
      if (content.length > 0) {
        result.input.push({
          type: RESPONSES_ITEM.MESSAGE,
          role: msg.role,
          content
        });
      }
    }

    // Convert tool calls
    if (msg.role === ROLE.ASSISTANT && msg.tool_calls) {
      for (const tc of msg.tool_calls) {
        // Skip nameless calls — strict Responses upstreams reject them (#444)
        const rawName = tc.function?.name ?? tc.custom?.name;
        const name = isString(rawName) ? rawName.trim() : "";
        if (!name) continue;
        if (tc.type === "custom" || resolveDeclaredCustom(declaredToolTypes, name) === true) {
          const callId = responsesCallId(tc.id);
          customCallIds.add(callId);
          result.input.push({
            type: RESPONSES_ITEM.CUSTOM_TOOL_CALL,
            call_id: callId,
            name: name.slice(0, MAX_TOOL_NAME_LEN),
            input: chatCustomToolInput(tc)
          });
          continue;
        }
        result.input.push({
          type: RESPONSES_ITEM.FUNCTION_CALL,
          call_id: responsesCallId(tc.id),
          name: name.slice(0, MAX_TOOL_NAME_LEN),
          arguments: coerceResponsesArguments(tc.function?.arguments, name, resolveDeclaredCustom(declaredToolTypes, name))
        });
      }
    }

    // Convert tool results - output must be a string for Responses API
    if (msg.role === ROLE.TOOL) {
      // Responses has no tool-error flag; retain failure meaning in its output text.
      const errorPrefix = msg.is_error === true ? "[Tool error]\n" : "";
      // Image parts stay media: Responses accepts an input_text/input_image array (#1332).
      const hasImage = Array.isArray(msg.content) && msg.content.some((c) => c?.type === OPENAI_BLOCK.IMAGE_URL || c?.type === RESPONSES_ITEM.INPUT_IMAGE || (c?.type === OPENAI_BLOCK.IMAGE && Boolean(parseDataUri(c.image))));
      const output = hasImage ?
      [
      ...(errorPrefix ? [{ type: RESPONSES_ITEM.INPUT_TEXT, text: errorPrefix }] : []),
      ...msg.content.map((c) => chatPartToResponses(c, RESPONSES_ITEM.INPUT_TEXT))] :
      `${errorPrefix}${coerceResponsesOutput(msg.content)}`;
      // No tool_call_id means no call to pair with: drop the output rather than
      // manufacture an id for it (OmniRoute #20243).
      if (!isString(msg.tool_call_id) || msg.tool_call_id.trim() === "") continue;
      const callId = responsesCallId(msg.tool_call_id);
      result.input.push({
        type: customCallIds.has(callId) ? RESPONSES_ITEM.CUSTOM_TOOL_CALL_OUTPUT : RESPONSES_ITEM.FUNCTION_CALL_OUTPUT,
        call_id: callId,
        output
      });
    }
  }

  // Join all non-empty system/developer texts with "\n", or leave "" (will be filled by executor)
  result.instructions = instructionParts.join("\n");

  // Convert tools format
  if (body.tools && Array.isArray(body.tools)) {
    result.tools = body.tools.map((tool) => {
      if (tool.type === OPENAI_BLOCK.FUNCTION) {
        // Strict upstreams reject nameless/overlong tool declarations
        const name = normalizeResponsesToolName(tool.function?.name);
        if (!name) return null;
        return {
          type: OPENAI_BLOCK.FUNCTION,
          name,
          description: String(tool.function.description || ""),
          parameters: normalizeToolParameters(normalizeToolSchema(tool.function.parameters, name)),
          // The Responses API requires `strict` on every function tool; default to
          // false (non-strict) instead of forwarding an undefined field.
          strict: isBoolean(tool.function.strict) ? tool.function.strict : false
        };
      }
      // Chat nests custom tools under `custom`; Responses declares them flat (#1344).
      if (tool.type === "custom") {
        const name = normalizeResponsesToolName(tool.custom?.name ?? tool.name);
        if (!name) return null;
        const source = isPlainToolChoiceObject(tool.custom) ? tool.custom : tool;
        return { ...source, type: "custom", name };
      }
      return tool;
    }).filter(Boolean);
  }

  /**
   * Preserve a caller-provided Responses `include` array on the Responses wire
   * (OmniRoute #2154, merged upstream as fca89049c90127b48380c624879fb01bd3d5b5c8).
   * A chat client that asks for `reasoning.encrypted_content` otherwise loses the
   * request on the way upstream, the provider answers with an empty reasoning
   * summary, and the client sees no thinking stream at all.
   *
   * Only entries the Responses contract defines are carried
   * (RESPONSES_INCLUDE_ENTRIES): an unknown value is dropped instead of being
   * forwarded to an upstream that would answer 400 for it, and nothing is
   * invented here — the target still owns its own policy (the Codex executor
   * include default, the per-model `dropInclude` filter in
   * translator/concerns/paramSupport.js).
   */
  if (Array.isArray(body.include) && body.include.length > 0) {
    const requested = body.include.filter((entry) => isString(entry) && RESPONSES_INCLUDE_ENTRIES.includes(entry));
    if (requested.length > 0) result.include = requested;
  }

  // Only the Claude native-search pivot may force a hosted search choice.
  const claudeSearch = body[CLAUDE_NATIVE_TOOLS]?.some(tool => tool.type === "web_search_20250305") && result.tools?.some(tool => tool.type === OPENAI_BLOCK.WEB_SEARCH);
  if (claudeSearch) {
    // Merge with the caller's own entries instead of replacing them: the
    // native-search include is added, the caller's array is kept.
    const include = Array.isArray(result.include) ? result.include : [];
    if (!include.includes(RESPONSES_INCLUDE.WEB_SEARCH_CALL_ACTION_SOURCES)) include.push(RESPONSES_INCLUDE.WEB_SEARCH_CALL_ACTION_SOURCES);
    result.include = include;
  }
  // Responses text settings take precedence over Chat structured output settings.
  if (body.text !== undefined) {
    result.text = body.text;
  } else if (body.response_format?.type === "json_schema") {
    const { name, schema, strict, description } = body.response_format.json_schema || body.response_format;
    result.text = { format: { type: "json_schema", name, schema, strict, description } };
  } else if (body.response_format?.type === "json_object") {
    result.text = { format: { type: "json_object" } };
  }
  if (body.temperature !== undefined) result.temperature = body.temperature;
  normalizeResponsesOutputLimit(body, result);
  if (body.top_p !== undefined) result.top_p = body.top_p;
  // Preserve explicit false: Responses otherwise permits parallel tool calls.
  if (body.parallel_tool_calls !== undefined) result.parallel_tool_calls = body.parallel_tool_calls;
  // Allowlist converter drops invalid shapes; also omit when no declarations
  // survived filtering (OpenAI rejects a forced choice with no tools).
  if (Array.isArray(result.tools) && result.tools.length > 0) {
    const converted = claudeSearch && body.tool_choice?.type === OPENAI_BLOCK.WEB_SEARCH ?
      { type: OPENAI_BLOCK.WEB_SEARCH } : convertChatToolChoiceToResponses(body.tool_choice);
    if (converted !== undefined) result.tool_choice = converted;
  }
  if (body.reasoning !== undefined) result.reasoning = body.reasoning;
  // A null effort asks for nothing: leave the caller's `reasoning` untouched.
  if (body.reasoning_effort != null) {
    const reasoning = result.reasoning && isObject(result.reasoning) && !Array.isArray(result.reasoning) ? result.reasoning : {};
    result.reasoning = { summary: "auto", ...reasoning, effort: body.reasoning_effort };
  }
  if (body.service_tier !== undefined) result.service_tier = body.service_tier;
  if (body.prompt_cache_key !== undefined) result.prompt_cache_key = body.prompt_cache_key;

  result.input = stripOrphanedToolOutputs(result.input);
  // Mirror of the cleanup above: a historical tool call whose output never
  // arrived is paired with the empty compatibility result it is missing, so a
  // strict Responses upstream does not reject the whole request with
  // 400 "No tool output found for function call <id>" (OmniRoute #15216).
  result.input = pairHistoricalToolCalls(result.input);

  return ensureResponsesInputOrContinuity(result);
}

// Register both directions
register(FORMATS.OPENAI_RESPONSES, FORMATS.OPENAI, openaiResponsesToOpenAIRequest, null);
register(FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, openaiToOpenAIResponsesRequest, null);
