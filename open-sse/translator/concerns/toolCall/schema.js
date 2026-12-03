import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";

/**
 * Tool-schema sanitation layer.
 *
 * Owns provider-boundary repairs to tool parameter JSON Schemas. It never
 * renames tools and never mutates caller input: every repaired tool and
 * function object is a shallow copy, and untouched tools keep their reference.
 * Data-carrying keywords (`default`, `const`, `examples`, `enum`) and literal
 * property names are copied verbatim, so only real `pattern` constraints are
 * validated.
 */

const DATA_KEYWORDS = new Set(["default", "const", "examples", "enum"]);

function normalizeSchemaPatterns(value, inProperties = false) {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeSchemaPatterns(item));
  }
  if (!value || !isObject(value)) return value;

  const normalized = {};
  for (const [key, child] of Object.entries(value)) {
    if (!inProperties && DATA_KEYWORDS.has(key)) {
      normalized[key] = child;
      continue;
    }
    if (key === "pattern" && !inProperties && isString(child)) {
      try {
        new RegExp(child);
      } catch {
        continue;
      }
    }
    normalized[key] = normalizeSchemaPatterns(child, !inProperties && key === "properties");
  }
  return normalized;
}

/**
 * Remove only malformed JSON-Schema regex constraints at OpenRouter's final
 * OpenAI-format boundary. Property names remain literal and caller input is
 * never mutated.
 */
export function normalizeOpenRouterToolSchemas(provider, tools) {
  if (provider !== "openrouter" || !Array.isArray(tools)) return tools;

  return tools.map((tool) => {
    if (!tool?.function || !isObject(tool.function)) return tool;
    return {
      ...tool,
      function: {
        ...tool.function,
        parameters: normalizeSchemaPatterns(tool.function.parameters),
      },
    };
  });
}
