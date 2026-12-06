// Shared Gemini/Antigravity → OpenAI request helpers.
//
// These three helpers describe one Gemini turn and its generation config:
// which OpenAI role a Gemini content maps to, how a Gemini toolConfig becomes
// an OpenAI tool_choice, and how Gemini stop sequences become an OpenAI stop
// list. The Gemini and the Antigravity request translators both need them, so
// they live in a concern instead of in one sibling request module.
import { isString } from "../../utils/typeChecks.js";
import { GEMINI_ROLE, OPENAI_BLOCK, ROLE } from "../schema/index.js";

/**
 * toolConfig → tool_choice (inverse of openai-to-gemini). VALIDATED has no OpenAI
 * equivalent; it is closest to "auto" (model may answer or call, args schema-checked).
 */
export function applyGeminiToolChoice(result, toolConfig) {
  const fcc = toolConfig?.functionCallingConfig;
  if (result.tools?.length && fcc?.mode) {
    const names = fcc.allowedFunctionNames;
    if (fcc.mode === "NONE") result.tool_choice = "none";
    else if (fcc.mode === "AUTO" || fcc.mode === "VALIDATED") result.tool_choice = "auto";
    else if (fcc.mode === "ANY") {
      // OpenAI has no allow-list: declare only the allowed tools. Names matching no declared
      // tool are ignored (keep every tool) so "required" never ships with an empty tool list.
      const allowed = names?.length ? result.tools.filter((t) => names.includes(t.function.name)) : [];
      if (allowed.length) result.tools = allowed;
      result.tool_choice = result.tools.length === 1 && allowed.length
        ? { type: OPENAI_BLOCK.FUNCTION, function: { name: result.tools[0].function.name } }
        : "required";
    }
  }
}

/** OpenAI accepts at most four stop sequences. */
export function applyGeminiStopSequences(result, generationConfig) {
  const stop = Array.isArray(generationConfig?.stopSequences) ?
    generationConfig.stopSequences.filter((sequence) => isString(sequence) && sequence).slice(0, 4) : [];
  if (stop.length) result.stop = stop;
}

/**
 * OpenAI role of a Gemini content. Older clients send `function` or `tool` for tool results
 * sent as the user's turn, and single-turn requests omit the role: those map to user, with an
 * omitted role inferred from the parts (functionCall or thought parts mean the model spoke).
 * Any other explicit role (`model`) stays assistant.
 */
export function geminiTurnRole(content) {
  const role = isString(content?.role) ? content.role.trim().toLowerCase() : "";
  if (role === GEMINI_ROLE.USER || role === "function" || role === "tool") return ROLE.USER;
  if (role) return ROLE.ASSISTANT;
  const parts = Array.isArray(content?.parts) ? content.parts : [];
  return parts.some((part) => part && (part.functionCall || part.thought === true)) ? ROLE.ASSISTANT : ROLE.USER;
}
