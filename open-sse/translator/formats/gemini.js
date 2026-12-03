// Gemini translator facade: stable exports and ordered schema orchestration.
import { safeParseJSON } from "../concerns/json.js";
import { normalizeToolSchema } from "../concerns/toolSchema.js";
import { isObject } from "../../../src/shared/utils/typeChecks.js";
import { resolveJsonSchemaRefs, resolveStructuredOutputRefs } from "./gemini/schemaRefs.js";
import {
  UNSUPPORTED_SCHEMA_CONSTRAINTS, normalizeGeminiParameterRoot,
  removeUnsupportedKeywords, convertConstToEnum, convertEnumValuesToStrings,
  mergeAllOf, collectNullableNodes, convertPrefixItems, flattenAnyOfOneOf,
  flattenTypeArrays, restoreNullableNodes, ensureObjectType, ensureArrayItems,
  enforceTypeConstraints,
} from "./gemini/schemaTransforms.js";
export { UNSUPPORTED_SCHEMA_CONSTRAINTS, normalizeGeminiParameterRoot, liftGeminiNonStringEnums } from "./gemini/schemaTransforms.js";
export { convertOpenAIContentToParts, extractTextContent } from "./gemini/content.js";
export { sanitizeFunctionResponseResult, geminiCliOutputText, applyGemini4RequestRules, groupGeminiFunctionResponses } from "./gemini/functionResponses.js";

// Default safety settings
export const DEFAULT_SAFETY_SETTINGS = [
{ category: "HARM_CATEGORY_HATE_SPEECH", threshold: "OFF" },
{ category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "OFF" },
{ category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "OFF" },
{ category: "HARM_CATEGORY_HARASSMENT", threshold: "OFF" }];


// Try parse JSON safely (null fallback on parse error; re-export keeps legacy API)
export function tryParseJSON(str) {
  return safeParseJSON(str, null);
}

// Generate request ID
export function generateRequestId() {
  return `agent-${crypto.randomUUID()}`;
}

// Generate session ID (binary-compatible format: UUID + timestamp)
export function generateSessionId() {
  return crypto.randomUUID() + Date.now().toString();
}

// Generate project ID
export function generateProjectId() {
  const adjectives = ["useful", "bright", "swift", "calm", "bold"];
  const nouns = ["fuze", "wave", "spark", "flow", "core"];
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  return `${adj}-${noun}-${crypto.randomUUID().slice(0, 5)}`;
}

/**
 * Compatibility-only property added to an object schema that would otherwise
 * be empty (Gemini rejects `OBJECT` with no properties). The model fills it, so
 * response translators remove it again where it was inserted.
 */
export const GEMINI_PLACEHOLDER_KEY = "reason";
export const GEMINI_PLACEHOLDER_DESCRIPTION = "Brief explanation of why you are calling this tool";
const placeholderProperties = () => ({ [GEMINI_PLACEHOLDER_KEY]: { type: "string", description: GEMINI_PLACEHOLDER_DESCRIPTION } });

/**
 * Build the parameter schema DurinDoor sends for one client tool on the Gemini
 * request path: tool-schema validation, bare-map root coercion, then the cleaner.
 * Shared by the request translators and the response-side placeholder resolver so
 * both see the same transformation. `options.placeholderPaths` is forwarded to the cleaner.
 */
export function buildGeminiToolParameters(raw, name, options) {
  return cleanJSONSchemaForAntigravity(
    structuredClone(normalizeGeminiParameterRoot(normalizeToolSchema(raw, name)) || { type: "object", properties: {} }),
    options
  );
}

// Clean JSON Schema for Antigravity API compatibility - removes unsupported keywords recursively.
// `placeholderPaths`, when an array, receives one entry per node that got the placeholder
// property: a list of `{ property: name }` / `{ items: true }` steps from the schema root.
export function cleanJSONSchemaForAntigravity(schema, { preserveNullable = false, placeholderPaths = null, structuredOutput = false } = {}) {
  if (structuredOutput && (!schema || !isObject(schema) || Array.isArray(schema))) {
    return resolveStructuredOutputRefs(schema);
  }
  if (!schema || !isObject(schema)) return schema;

  // Mutate directly (schema is only used once per request)
  let cleaned = structuredOutput ? resolveStructuredOutputRefs(schema) : schema;

  // Phase 0: Resolve $ref pointers BEFORE removing unsupported keywords.
  // This inlines referenced definitions so that the schema is self-contained.
  // Without this, $ref removal leaves empty objects that get placeholder-filled,
  // producing invalid schemas that Google Antigravity rejects (bug #2877/#2884).
  if (!structuredOutput) resolveJsonSchemaRefs(cleaned);

  convertConstToEnum(cleaned);
  convertEnumValuesToStrings(cleaned);

  mergeAllOf(cleaned);
  const nullableNodes = preserveNullable ? new Set() : null;
  if (nullableNodes) collectNullableNodes(cleaned, nullableNodes);
  convertPrefixItems(cleaned, preserveNullable);
  flattenAnyOfOneOf(cleaned);
  flattenTypeArrays(cleaned);
  if (nullableNodes) restoreNullableNodes(nullableNodes);
  // Phase 2.5: Infer missing type=object when properties exist (Gemini requirement)
  ensureObjectType(cleaned);
  ensureArrayItems(cleaned);

  // Phase 3: Remove all unsupported keywords at ALL levels (including inside arrays)
  removeUnsupportedKeywords(cleaned, UNSUPPORTED_SCHEMA_CONSTRAINTS);

  // Phase 4: Cleanup required fields recursively.
  // Descend only into real schema nodes — the values of the `properties` map
  // and the `items` schema. The name-map keys under `properties` are
  // user-chosen parameter names, not schema keywords (#2884).
  function cleanupRequired(obj) {
    if (!obj || !isObject(obj)) return;

    // A draft-3 style boolean (or other non-list) `required` is invalid here.
    if (obj.required !== undefined && !Array.isArray(obj.required)) delete obj.required;

    if (obj.required && obj.properties) {
      const validRequired = obj.required.filter((field) =>
      Object.prototype.hasOwnProperty.call(obj.properties, field)
      );
      if (validRequired.length === 0) {
        delete obj.required;
      } else {
        obj.required = validRequired;
      }
    }

    if (obj.properties && isObject(obj.properties)) {
      for (const v of Object.values(obj.properties)) {
        if (v && isObject(v)) cleanupRequired(v);
      }
    }
    if (obj.items && isObject(obj.items)) cleanupRequired(obj.items);
  }

  cleanupRequired(cleaned);

  // Phase 5: Add placeholder for empty object schemas (Antigravity requirement).
  // Descend only into real schema nodes — the values of the `properties` map
  // and the `items` schema. The name-map keys under `properties` are
  // user-chosen parameter names, not schema keywords (#2884).
  function addPlaceholders(obj, path) {
    if (!obj || !isObject(obj)) return;

    // Empty schema {} (no type, no properties) after $ref removal — treat as object with placeholder
    if (Object.keys(obj).length === 0) {
      obj.type = "object";
      obj.properties = placeholderProperties();
      obj.required = [GEMINI_PLACEHOLDER_KEY];
      placeholderPaths?.push(path);
      return;
    }

    if (obj.type === "object") {
      if (!obj.properties || Object.keys(obj.properties).length === 0) {
        obj.properties = placeholderProperties();
        obj.required = [GEMINI_PLACEHOLDER_KEY];
        placeholderPaths?.push(path);
      }
    }

    if (obj.properties && isObject(obj.properties)) {
      for (const [name, v] of Object.entries(obj.properties)) {
        if (v && isObject(v)) addPlaceholders(v, placeholderPaths ? [...path, { property: name }] : path);
      }
    }
    if (obj.items && isObject(obj.items)) addPlaceholders(obj.items, placeholderPaths ? [...path, { items: true }] : path);
  }

  addPlaceholders(cleaned, []);

  // Phase 6: Enforce Gemini protobuf type predicates (items only on array,
  // properties/required only on object). Runs after placeholders so empty
  // `items: {}` is already replaced by ensureArrayItems, and stray items on
  // non-array nodes left by multi-type flattening are stripped.
  enforceTypeConstraints(cleaned);

  return cleaned;
}
