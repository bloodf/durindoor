/** Owns tool declarations, namespace qualification and the Chat-to-Responses tool-choice allowlist. */
import { OPENAI_BLOCK } from "../../schema/index.js";
import { sanitizeToolSchemaParameters } from "../../concerns/toolSchema.js";
import { isBoolean, isObject, isString } from "../../../../src/shared/utils/typeChecks.js";

/** Copy only an explicit boolean strict flag, retaining the function object identity. */
export function withBooleanStrict(fn, source) {
  if (isBoolean(source.strict)) fn.strict = source.strict;
  return fn;
}
export const MAX_TOOL_NAME_LEN = 128;

/**
 * Trim and clamp a tool name to the Responses max length. Declarations and
 * tool_choice must share this so a padded or overlong forced name still matches
 * `tools[]` after Chat→Responses lowering.
 */
export function normalizeResponsesToolName(name) {
  if (!isString(name)) return "";
  return name.trim().slice(0, MAX_TOOL_NAME_LEN);
}

/** Responses string tool_choice modes (exact match only). */
const RESPONSES_STRING_TOOL_CHOICES = new Set(["auto", "none", "required"]);
/** Responses `allowed_tools.mode` values. */
const RESPONSES_ALLOWED_TOOLS_MODES = new Set(["auto", "required"]);

/**
 * Plain object check that excludes `null` and arrays. Shared `isObject` treats
 * `null` as an object in this codebase, so converters must not use it bare.
 */
export function isPlainToolChoiceObject(value) {
  return value !== null && isObject(value) && !Array.isArray(value);
}

/**
 * Lower one allowed_tools list entry. Null / array / non-objects drop; Chat
 * function/custom nestings flatten and normalize; other plain entries with a
 * non-empty string type (hosted Responses shapes) pass through.
 */
function convertChatAllowedToolEntry(entry) {
  if (!isPlainToolChoiceObject(entry)) return null;
  if (entry.type === OPENAI_BLOCK.FUNCTION) {
    const name = normalizeResponsesToolName(entry.function?.name ?? entry.name);
    return name ? { type: OPENAI_BLOCK.FUNCTION, name } : null;
  }
  if (entry.type === "custom") {
    const name = normalizeResponsesToolName(entry.custom?.name ?? entry.name);
    return name ? { type: "custom", name } : null;
  }
  return isString(entry.type) && entry.type ? entry : null;
}

/**
 * Allowlist Chat Completions `tool_choice` into a Responses request value.
 * Returns a valid Responses `tool_choice`, or `undefined` for anything main
 * would have dropped / Responses would reject:
 * - strings exactly `"auto"` | `"none"` | `"required"`
 * - `{type:"function", name}` (Chat `{function:{name}}` still accepted) with a
 *   non-blank name after `normalizeResponsesToolName`
 * - `{type:"custom", name}` with a non-blank normalized name
 * - `{type:"allowed_tools", mode:"auto"|"required", tools:[...]}` with at least
 *   one valid entry after skipping null/invalid entries
 * Everything else → `undefined`. Callers must still omit the field when the
 * filtered `tools` declaration list is empty.
 */
export function convertChatToolChoiceToResponses(choice) {
  if (isString(choice)) {
    return RESPONSES_STRING_TOOL_CHOICES.has(choice) ? choice : undefined;
  }
  if (!isPlainToolChoiceObject(choice)) return undefined;

  if (choice.type === OPENAI_BLOCK.FUNCTION) {
    const name = normalizeResponsesToolName(choice.function?.name ?? choice.name);
    return name ? { type: OPENAI_BLOCK.FUNCTION, name } : undefined;
  }

  if (choice.type === "custom") {
    const name = normalizeResponsesToolName(choice.custom?.name ?? choice.name);
    return name ? { type: "custom", name } : undefined;
  }

  if (choice.type === "allowed_tools") {
    const nested = isPlainToolChoiceObject(choice.allowed_tools) ? choice.allowed_tools : null;
    const mode = nested?.mode ?? choice.mode;
    if (!RESPONSES_ALLOWED_TOOLS_MODES.has(mode)) return undefined;
    const toolsSrc = Array.isArray(nested?.tools) ?
      nested.tools :
      Array.isArray(choice.tools) ? choice.tools : [];
    const tools = toolsSrc.map(convertChatAllowedToolEntry).filter(Boolean);
    if (tools.length === 0) return undefined;
    return { type: "allowed_tools", mode, tools };
  }

  return undefined;
}

/**
 * Chat Completions has no custom-tool type, so a Responses custom (freeform) tool becomes a
 * function whose single parameter is the raw `input` string. The response translator
 * re-emits it as a custom_tool_call by name (OmniRoute #7905).
 */
export function lowerCustomTool(tool, name, description) {
  const formatHint = [tool.format?.syntax, tool.format?.definition].filter(Boolean).join("\n");
  return {
    type: OPENAI_BLOCK.FUNCTION,
    function: withBooleanStrict({
      name,
      description: [String(description || ""), formatHint].filter(Boolean).join("\n\n"),
      parameters: sanitizeToolSchemaParameters({
        type: "object",
        properties: { input: { type: "string", description: "Raw freeform input for this custom tool" } },
        required: ["input"],
        additionalProperties: false
      }, name)
    }, tool)
  };
}

/** `{ name, namespace }` -> the expanded `{namespace}.{name}` declaration name. */
export function qualifyNamespacedName({ name, namespace }) {
  if (!isString(name) || !isString(namespace) || !namespace || name.startsWith(`${namespace}.`)) return name;
  return `${namespace}.${name}`;
}

export function qualifyNamespacedChoice(choice) {
  const qualify = (entry) => {
    if (!entry || !isObject(entry) || !isString(entry.namespace)) return entry;
    const { namespace, ...rest } = entry;
    return { ...rest, name: qualifyNamespacedName({ name: entry.name, namespace }) };
  };
  const qualified = qualify(choice);
  return Array.isArray(qualified.tools) ? { ...qualified, tools: qualified.tools.map(qualify) } : qualified;
}

