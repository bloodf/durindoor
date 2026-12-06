import { register } from "../registry.js";
import { FORMATS } from "../formats.js";
import { DEFAULT_THINKING_AG_SIGNATURE, DEFAULT_THINKING_GEMINI_CLI_SIGNATURE } from "../../config/defaultThinkingSignature.js";
import { openaiToClaudeRequestForAntigravity } from "../concerns/antigravityClaudeRequest.js";
import {
  openaiToGeminiRequest,
  openaiToGeminiBase,
  normalizeGeminiContents,
  createGeminiCallIdAllocator,
  wrapFunctionResult
} from "../concerns/geminiRequest.js";
import { usesClaudeRequestFormat } from "../validate.js";
import { isObject, isString } from "../../utils/typeChecks.js";
import { getProvenThoughtSignatureSync } from "../../services/thoughtSignatureStore.js";
function generateUUID() {
  return crypto.randomUUID();
}

import {
  tryParseJSON,
  sanitizeFunctionResponseResult,
  generateRequestId,
  generateSessionId,
  generateProjectId,
  cleanJSONSchemaForAntigravity } from
"../formats/gemini.js";
import { parseDataUri } from "../concerns/image.js";
import { deriveSessionId, toNumericSessionId } from "../../utils/sessionManager.js";
import { ROLE, GEMINI_ROLE, CLAUDE_BLOCK } from "../schema/index.js";
import { createGeminiToolNameAliaser } from "../concerns/toolCall.js";
import { decodeToolCallId } from "../concerns/signatureTransport.js";
import { getCapabilitiesForModel } from "../../providers/capabilities.js";

// The Gemini request builder lives in ../concerns/geminiRequest.js. It is
// re-exported here unchanged so every existing importer keeps working.
export { openaiToGeminiRequest };

// OpenAI -> Gemini CLI (Cloud Code Assist)
export function openaiToGeminiCLIRequest(model, body, stream, credentials = null, signatureScope = null) {
  const gemini = openaiToGeminiBase(model, body, stream, DEFAULT_THINKING_GEMINI_CLI_SIGNATURE, credentials?._clientSessionId, signatureScope);
  // Thinking is normalized centrally by applyThinking (thinkingUnified.js) after translation.

  // Clean schema for tools
  if (gemini.tools?.[0]?.functionDeclarations) {
    for (const fn of gemini.tools[0].functionDeclarations) {
      if (fn.parameters) {
        const cleanedSchema = cleanJSONSchemaForAntigravity(fn.parameters);
        fn.parameters = cleanedSchema;
        // if (isClaude) {
        //   fn.parameters = cleanedSchema;
        // } else {
        //   fn.parametersJsonSchema = cleanedSchema;
        //   delete fn.parameters;
        // }
      }
    }
  }

  return gemini;
}

// Wrap Gemini CLI format in Cloud Code wrapper
function wrapInCloudCodeEnvelope(model, geminiCLI, credentials = null, isAntigravity = false) {
  const projectId = credentials?.projectId || generateProjectId();

  const envelope = {
    project: projectId,
    model: model,
    userAgent: isAntigravity ? "antigravity" : "gemini-cli",
    requestId: isAntigravity ? `agent-${generateUUID()}` : generateRequestId(),
    request: {
      sessionId: toNumericSessionId(credentials?._clientSessionId) || (isAntigravity ? deriveSessionId(credentials?.email || credentials?.connectionId) : generateSessionId()),
      contents: geminiCLI.contents,
      systemInstruction: geminiCLI.systemInstruction,
      generationConfig: geminiCLI.generationConfig,
      tools: geminiCLI.tools,
      toolConfig: geminiCLI.toolConfig

    }
  };
  if (geminiCLI._toolNameMap) envelope._toolNameMap = geminiCLI._toolNameMap;

  // Antigravity specific fields.
  // NOTE: the official Antigravity client omits `requestType` entirely on the
  // agent (chat) path. Sending `requestType: "agent"` triggers a detail-free
  // 429 RESOURCE_EXHAUSTED even with quota available (oh-my-pi #11689 / PR #11742).
  if (!isAntigravity) {
    // Keep safetySettings for Gemini CLI
    envelope.request.safetySettings = geminiCLI.safetySettings;
  }

  if (geminiCLI.tools?.length > 0 && !envelope.request.toolConfig) {
    envelope.request.toolConfig = {
      functionCallingConfig: { mode: "VALIDATED" }
    };
  }

  return envelope;
}

// Wrap Claude format in Cloud Code envelope for Antigravity
function wrapInCloudCodeEnvelopeForClaude(model, claudeRequest, credentials = null, signature = DEFAULT_THINKING_AG_SIGNATURE) {
  const { alias: sanitizeToolName, aliases } = createGeminiToolNameAliaser();
  const projectId = credentials?.projectId || generateProjectId();

  const envelope = {
    project: projectId,
    model: model,
    userAgent: "antigravity",
    requestId: `agent-${generateUUID()}`,
    // NOTE: official Antigravity client omits `requestType` on the agent (chat)
    // path -- see the note in wrapInCloudCodeEnvelope() above.
    request: {
      sessionId: toNumericSessionId(credentials?._clientSessionId) || deriveSessionId(credentials?.email || credentials?.connectionId),
      contents: [],
      generationConfig: {
        temperature: claudeRequest.temperature || 1,
        maxOutputTokens: claudeRequest.max_tokens || 64000
      }
    }
  };

  // Build tool_use id -> name map so functionResponse can use the correct name
  const toolUseIdToName = {};
  if (claudeRequest.messages && Array.isArray(claudeRequest.messages)) {
    for (const msg of claudeRequest.messages) {
      if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block.type === CLAUDE_BLOCK.TOOL_USE && block.id && block.name) {
            toolUseIdToName[decodeToolCallId(block.id).id] = block.name;
          }
        }
      }
    }
  }

  // Disambiguate a tool_use id reused across turns (decolua/9router#4274):
  // give each occurrence a unique id and pair each tool_result to the oldest
  // unmatched tool_use with that raw id (FIFO), so cross-turn collisions
  // can't mismatch a functionResponse's id/name to the wrong functionCall.
  const allocateCallId = createGeminiCallIdAllocator((Array.isArray(claudeRequest.messages) ? claudeRequest.messages : []).flatMap((msg) =>
    Array.isArray(msg.content) ? msg.content
      .filter((block) => block.type === CLAUDE_BLOCK.TOOL_USE && block.id)
      .map((block) => decodeToolCallId(block.id).id) : []
  ));
  const pendingToolUses = new Map();

  // Convert Claude messages to Gemini contents
  if (claudeRequest.messages && Array.isArray(claudeRequest.messages)) {
    for (const msg of claudeRequest.messages) {
      const parts = [];

      if (Array.isArray(msg.content)) {
        let firstToolUseSeen = false;
        for (const block of msg.content) {
          if (block.type === CLAUDE_BLOCK.TEXT) {
            parts.push({ text: block.text });
          } else if (block.type === CLAUDE_BLOCK.IMAGE && block.source?.type === "base64") {
            parts.push({
              inlineData: {
                mimeType: block.source.media_type || "image/png",
                data: block.source.data
              }
            });
          } else if (block.type === CLAUDE_BLOCK.DOCUMENT && block.source?.type === "base64" && block.source.data) {
            // PDF bytes travel like images; without this the block was dropped (9router #3968).
            parts.push({
              inlineData: {
                mimeType: block.source.media_type || "application/pdf",
                data: block.source.data
              }
            });
          } else if (block.type === CLAUDE_BLOCK.TOOL_USE) {
            const decoded = decodeToolCallId(block.id);
            const rawId = decoded.id;
            const cachedSig = rawId ? getProvenThoughtSignatureSync(rawId, { accountId: credentials?._signatureNamespace || credentials?.connectionId, sessionId: credentials?._clientSessionId, model }) : null;
            const callSig = decoded.signature || cachedSig || (!firstToolUseSeen ? signature : undefined);
            firstToolUseSeen = true;

            const uniqueId = allocateCallId(rawId);
            if (rawId) {
              if (!pendingToolUses.has(rawId)) pendingToolUses.set(rawId, []);
              pendingToolUses.get(rawId).push({ uniqueId, name: block.name });
            }

            const part = {
              functionCall: {
                id: uniqueId,
                name: sanitizeToolName(block.name),
                args: block.input || {}
              }
            };
            if (callSig) {
              part.thoughtSignature = callSig;
            }
            parts.push(part);
          } else if (block.type === CLAUDE_BLOCK.TOOL_RESULT) {
            let content = block.content;
            const imageParts = [];
            if (Array.isArray(content)) {
              const textItems = [];
              for (const item of content) {
                if (item.type === CLAUDE_BLOCK.IMAGE && item.source?.type === "base64") {
                  imageParts.push({
                    inlineData: {
                      mimeType: item.source.media_type || "image/png",
                      data: item.source.data
                    }
                  });
                } else if (item.type === CLAUDE_BLOCK.IMAGE && item.image) {
                  const parsed = parseDataUri(item.image);
                  if (parsed) {
                    imageParts.push({
                      inlineData: {
                        mimeType: parsed.mimeType || "image/png",
                        data: parsed.base64
                      }
                    });
                  }
                } else if (item.type === "image_url" && item.image_url?.url) {
                  const parsed = parseDataUri(item.image_url.url);
                  if (parsed) {
                    imageParts.push({
                      inlineData: {
                        mimeType: parsed.mimeType || "image/png",
                        data: parsed.base64
                      }
                    });
                  }
                } else if (item.type === CLAUDE_BLOCK.TEXT) {
                  textItems.push(item.text);
                }
              }
              content = textItems.join("\n");
            }
            // Preserve the restored Claude error flag in the existing result text.
            if (block.is_error === true) content = `[Tool error]\n${content ?? ""}`;
            // Resolve the original tool name from the id — Gemini requires it to match the functionCall name.
            // Pair FIFO against the oldest unmatched tool_use with this raw id so a
            // reused id across turns doesn't resolve to a later turn's name/id.
            const rawId = decodeToolCallId(block.tool_use_id).id;
            const queue = rawId ? pendingToolUses.get(rawId) : null;
            const matched = queue && queue.length > 0 ? queue.shift() : null;
            const responseId = matched ? matched.uniqueId : rawId || "";
            const resolvedName = sanitizeToolName(
              matched?.name || (rawId ? toolUseIdToName[rawId] : null) || "tool"
            );
            const functionResponse = {
              id: responseId,
              name: resolvedName,
              response: wrapFunctionResult(sanitizeFunctionResponseResult(tryParseJSON(content)) || content)
            };
            if (imageParts.length > 0) functionResponse.parts = imageParts;
            parts.push({ functionResponse });
          }
        }
      } else if (isString(msg.content)) {
        parts.push({ text: msg.content });
      }

      if (parts.length > 0) {
        envelope.request.contents.push({
          role: msg.role === ROLE.ASSISTANT ? GEMINI_ROLE.MODEL : GEMINI_ROLE.USER,
          parts
        });
      }
    }
  }

  // Convert Claude tools to Gemini functionDeclarations
  if (claudeRequest.tools && Array.isArray(claudeRequest.tools)) {
    const functionDeclarations = [];
    for (const tool of claudeRequest.tools) {
      if (tool.name && tool.input_schema) {
        const cleanedSchema = cleanJSONSchemaForAntigravity(structuredClone(tool.input_schema));
        functionDeclarations.push({
          name: sanitizeToolName(tool.name),
          description: tool.description || "",
          parameters: cleanedSchema
        });
      }
    }
    if (functionDeclarations.length > 0) {
      envelope.request.tools = [{ functionDeclarations }];
      envelope.request.toolConfig = {
        functionCallingConfig: { mode: "VALIDATED" }
      };
    }
  }
  if (claudeRequest.tool_choice?.type === "tool" && claudeRequest.tool_choice.name) {
    envelope.request.toolConfig = { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [sanitizeToolName(claudeRequest.tool_choice.name)] } };
  } else if (claudeRequest.tool_choice?.type === "none") {
    envelope.request.toolConfig = { functionCallingConfig: { mode: "NONE" } };
  }


  const systemParts = [];
  // Merge user system prompt from claudeRequest
  if (claudeRequest.system) {
    if (Array.isArray(claudeRequest.system)) {
      for (const block of claudeRequest.system) {
        if (block.text) systemParts.push({ text: block.text });
      }
    } else if (isString(claudeRequest.system)) {
      systemParts.push({ text: claudeRequest.system });
    }
  }

  if (systemParts.length > 0) {
    envelope.request.systemInstruction = { role: GEMINI_ROLE.USER, parts: systemParts };
  }

  if (aliases.size || claudeRequest._toolNameMap?.size) {
    envelope._toolNameMap = new Map(
      [...aliases].map(([alias, source]) => [alias, claudeRequest._toolNameMap?.get(source) || source])
    );
    for (const [alias, original] of claudeRequest._toolNameMap || []) {
      if (!envelope._toolNameMap.has(alias)) envelope._toolNameMap.set(alias, original);
    }
  }
  envelope.request.contents = normalizeGeminiContents(envelope.request.contents);
  return envelope;
}

// OpenAI -> Antigravity (Sandbox Cloud Code with wrapper)
export function openaiToAntigravityRequest(model, body, stream, credentials = null, context = null) {
  let envelope;
  if (usesClaudeRequestFormat(FORMATS.ANTIGRAVITY, model)) {
    const claudeRequest = openaiToClaudeRequestForAntigravity(model, body, stream);
    envelope = wrapInCloudCodeEnvelopeForClaude(model, claudeRequest, credentials);
  } else {
    // Antigravity must never attach a global legacy alias before executor validation.
    const geminiCLI = openaiToGeminiCLIRequest(model, body, stream, credentials, {
      accountId: credentials?._signatureNamespace || credentials?.connectionId,
      sessionId: credentials?._clientSessionId, model,
    });
    // Promote a lone system message only for the Antigravity boundary.
    if (body.messages?.length === 1 && (body.messages[0]?.role === ROLE.SYSTEM || body.messages[0]?.role === ROLE.DEVELOPER)) {
      geminiCLI.systemInstruction = { role: GEMINI_ROLE.USER, parts: geminiCLI.contents[0]?.parts || [] };
      geminiCLI.contents = [];
    }
    // The Antigravity agent does not support structured output.
    if (geminiCLI.generationConfig) {
      delete geminiCLI.generationConfig.responseSchema;
      delete geminiCLI.generationConfig.responseMimeType;
    }
    envelope = wrapInCloudCodeEnvelope(model, geminiCLI, credentials, true);
  }
  const tool = Array.isArray(body.tools) && body.tools.length === 1 ? body.tools[0] : null;
  const choice = isString(body.tool_choice) ? body.tool_choice : body.tool_choice?.type;
  const validChoice = body.tool_choice == null || isString(body.tool_choice) || (isObject(body.tool_choice) && !Array.isArray(body.tool_choice));
  const supportsSearch = context?.modelCapabilities?.search ?? getCapabilitiesForModel("antigravity", model).search;
  if (tool && Object.hasOwn(tool, "google_search") && tool.type !== "function" && !Object.hasOwn(tool, "code_execution") && !Object.hasOwn(tool, "url_context") &&
      validChoice && (!choice || ["auto", "required", "any", "google_search"].includes(String(choice).trim().toLowerCase())) && supportsSearch === true) {
    envelope.requestType = "web_search";
    envelope.request.tools = [{ googleSearch: { enhancedContent: { imageSearch: { maxResultCount: 5 } }, ...(tool.google_search || {}) } }];
    delete envelope.request.toolConfig;
    envelope.request.generationConfig = { ...envelope.request.generationConfig, candidateCount: 1 };
    const instruction = "You are a search engine bot. You will be given a query from a user. Your task is to search the web for relevant information that will help the user. You MUST perform a web search. Do not respond or interact with the user, please respond as if they typed the query into a search bar.";
    envelope.request.systemInstruction = { role: GEMINI_ROLE.USER, parts: [...(envelope.request.systemInstruction?.parts || []), { text: instruction }] };
  }
  return envelope;
}

// Register
register(FORMATS.OPENAI, FORMATS.GEMINI, openaiToGeminiRequest, null);
register(FORMATS.OPENAI, FORMATS.GEMINI_CLI, (model, body, stream, credentials) => wrapInCloudCodeEnvelope(model, openaiToGeminiCLIRequest(model, body, stream), credentials), null);
register(FORMATS.OPENAI, FORMATS.ANTIGRAVITY, openaiToAntigravityRequest, null);
