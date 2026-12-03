/** In-place schema passes. The facade owns their order and request-local nullable tracking. */
import { isBoolean, isNumber, isObject, isString } from "../../../../src/shared/utils/typeChecks.js";
export const UNSUPPORTED_SCHEMA_CONSTRAINTS = [
// Basic constraints (not supported by Gemini API)
"minLength", "maxLength", "exclusiveMinimum", "exclusiveMaximum",
"minItems", "maxItems", "multipleOf", "format",
// Tuple-array keywords; converted to items first, leftovers stripped
"prefixItems", "additionalItems",
// Claude rejects these in VALIDATED mode
"default", "examples",
// JSON Schema meta keywords ($ref/$defs are resolved by resolveJsonSchemaRefs in Phase 0;
// these remain as fallback cleanup for any unresolved remnants)
"$schema", "$defs", "definitions", "const", "$ref", "$comment",
// Annotation keywords (rejected by Gemini/Antigravity - e.g. MCP tool schemas set these)
"deprecated", "readOnly", "writeOnly",
"encrypted",
// Object validation keywords (not supported)
"additionalProperties", "propertyNames", "patternProperties", "enumDescriptions",
// Complex schema keywords (handled by flattenAnyOfOneOf/mergeAllOf)
"anyOf", "oneOf", "allOf", "not",
// Dependency keywords (not supported)
"dependencies", "dependentSchemas", "dependentRequired",
// Other unsupported keywords
"title", "optional", "~optional", "deprecated", "if", "then", "else", "contentMediaType", "contentEncoding",
// OpenAPI annotations and editor hints: Gemini rejects the whole tool list over one of them
"errorMessage", "errorMessages", "doNotSuggest", "suggestSortText", "discriminator", "xml", "externalDocs",
// UI/Styling properties (from Cursor tools - NOT JSON Schema standard)
"cornerRadius", "fillColor", "fontFamily", "fontSize", "fontWeight",
"gap", "padding", "strokeColor", "strokeThickness", "textColor"];


/**
 * Non-schema keys to remove only from schema nodes, never from user-defined
 * property name-maps where the same strings are valid property names.
 */
const STRAY_SCHEMA_KEYS = new Set(["value"]);

/**
 * Removes unsupported keywords from schema nodes while preserving every key
 * in a `properties` name-map and recursing into that map's values.
 * Vendor keys are dropped too: `x-` extensions and `~`-prefixed Standard Schema
 * metadata (Zod 4 / Valibot / ArkType, e.g. `~optional`), which Gemini rejects
 * with a 400 for the whole tool list.
 */
export function removeUnsupportedKeywords(obj, keywords, isPropertiesMap = false) {
  if (!obj || !isObject(obj)) return;

  if (Array.isArray(obj)) {
    for (const item of obj) removeUnsupportedKeywords(item, keywords);
    return;
  }

  const isSchemaNode = obj.type !== undefined || obj.properties !== undefined || obj.items !== undefined;
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    if (!isPropertiesMap && (keywords.includes(key) || key.startsWith("x-") || key.startsWith("~") || isSchemaNode && STRAY_SCHEMA_KEYS.has(key))) {
      delete obj[key];
      continue;
    }

    if (value && isObject(value)) {
      removeUnsupportedKeywords(value, keywords, !isPropertiesMap && key === "properties");
    }
  }
}

// Convert const to enum
export function convertConstToEnum(obj, isPropertiesMap = false) {
  if (!obj || !isObject(obj)) return;

  if (!isPropertiesMap && obj.const !== undefined && !obj.enum) {
    // Gemini rejects an empty enum value, so an empty or null const adds no enum.
    if (obj.const !== null && obj.const !== "") obj.enum = [obj.const];
    else if (!obj.type) obj.type = "string";
    delete obj.const;
  }

  for (const [key, value] of Object.entries(obj)) {
    if (value && isObject(value)) {
      convertConstToEnum(value, !isPropertiesMap && key === "properties");
    }
  }
}

// Gemini's Schema.enum is only valid for Type.STRING (ai.google.dev/api/caching#Schema).
// String enums are kept and stringified. Numeric/boolean enums keep their declared type
// and numeric constraints (minimum/maximum); only the unsupported enum list is lifted
// into the description so the model still sees the allowed values. Client-side
// validation of the original tool schema is untouched.
const NON_STRING_ENUM_TYPES = new Set(["integer", "number", "boolean"]);

function enumNodeType(obj) {
  const types = (Array.isArray(obj.type) ? obj.type : [obj.type]).filter((t) => isString(t) && t !== "null");
  return types.length === 1 ? types[0] : undefined;
}

function inferEnumValueType(values) {
  const present = values.filter((v) => v !== null);
  if (present.length === 0) return undefined;
  if (present.every((v) => isBoolean(v))) return "boolean";
  if (present.every((v) => isNumber(v) && Number.isFinite(v))) {
    return present.every(Number.isInteger) ? "integer" : "number";
  }
  return undefined;
}

// Lift a numeric/boolean enum off one schema node. Returns true when the node was handled.
function liftNonStringEnum(obj) {
  const type = enumNodeType(obj) || (obj.type === undefined ? inferEnumValueType(obj.enum) : undefined);
  if (!NON_STRING_ENUM_TYPES.has(type)) return false;
  if (obj.type === undefined) obj.type = type;
  const hint = `Allowed values: ${obj.enum.filter((v) => v !== null).map((v) => JSON.stringify(v)).join(", ")}.`;
  obj.description = isString(obj.description) && obj.description ? `${obj.description} ${hint}` : hint;
  delete obj.enum;
  return true;
}

// Apply the numeric/boolean enum contract in place to a schema that is not otherwise
// cleaned (the direct Claude -> Gemini route). Valid string enum values and every
// other keyword are untouched; only empty enum members are dropped.
export function liftGeminiNonStringEnums(schema, isPropertiesMap = false) {
  if (!schema || !isObject(schema)) return schema;
  // Gemini rejects empty enum members on this route too; drop them first.
  if (!isPropertiesMap) dropEmptyEnumValues(schema);
  if (!isPropertiesMap && Array.isArray(schema.enum)) liftNonStringEnum(schema);
  for (const [key, value] of Object.entries(schema)) {
    if (value && isObject(value)) liftGeminiNonStringEnums(value, !isPropertiesMap && key === "properties");
  }
  return schema;
}

// Gemini answers 400 "cannot be empty" for an empty enum list or enum value.
// Drop null, empty and whitespace-only values (CLIProxyAPI 54ed2ba), and the
// whole keyword when nothing usable is left. Other values keep their spelling.
const isEmptyEnumValue = (v) => v === null || v === undefined || isString(v) && v.trim() === "";

function dropEmptyEnumValues(obj) {
  if (obj.enum === undefined) return;
  const values = Array.isArray(obj.enum) ? obj.enum.filter((v) => !isEmptyEnumValue(v)) : [];
  if (values.length > 0) {
    obj.enum = values;
    return;
  }
  delete obj.enum;
  if (!obj.type && !["properties", "items", "anyOf", "oneOf", "allOf"].some((key) => obj[key])) {
    obj.type = "string";
  }
}

// Convert enum values to strings (Gemini requires string enum values + explicit type:"string")
export function convertEnumValuesToStrings(obj, isPropertiesMap = false) {
  if (!obj || !isObject(obj)) return;

  if (!isPropertiesMap) dropEmptyEnumValues(obj);

  if (!isPropertiesMap && obj.enum && !liftNonStringEnum(obj)) {
    obj.enum = obj.enum.map((v) => String(v));
    // Gemini API requires type:"string" when enum is present — without it returns 400
    if (!obj.type) {
      obj.type = "string";
    }
  }

  for (const [key, value] of Object.entries(obj)) {
    if (value && isObject(value)) {
      convertEnumValuesToStrings(value, !isPropertiesMap && key === "properties");
    }
  }
}

// Merge allOf schemas
export function mergeAllOf(obj) {
  if (!obj || !isObject(obj)) return;

  if (obj.allOf && Array.isArray(obj.allOf)) {
    const merged = {};

    for (const item of obj.allOf) {
      if (item.properties) {
        if (!merged.properties) merged.properties = {};
        Object.assign(merged.properties, item.properties);
      }
      if (item.required && Array.isArray(item.required)) {
        if (!merged.required) merged.required = [];
        for (const req of item.required) {
          if (!merged.required.includes(req)) {
            merged.required.push(req);
          }
        }
      }
    }

    delete obj.allOf;
    if (merged.properties) obj.properties = { ...obj.properties, ...merged.properties };
    if (merged.required) obj.required = [...(obj.required || []), ...merged.required];
  }

  for (const value of Object.values(obj)) {
    if (value && isObject(value)) {
      mergeAllOf(value);
    }
  }
}

// Select best schema from anyOf/oneOf
function selectBest(items) {
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    let score = 0;
    const type = item.type;

    if (type === "object" || item.properties) {
      score = 3;
    } else if (type === "array" || item.items) {
      score = 2;
    } else if (type && type !== "null") {
      score = 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

// Flatten anyOf/oneOf
export function flattenAnyOfOneOf(obj) {
  if (!obj || !isObject(obj)) return;

  if (obj.anyOf && Array.isArray(obj.anyOf) && obj.anyOf.length > 0) {
    const nonNullSchemas = obj.anyOf.filter((s) => s && s.type !== "null");
    if (nonNullSchemas.length > 0) {
      const bestIdx = selectBest(nonNullSchemas);
      const selected = nonNullSchemas[bestIdx];
      delete obj.anyOf;
      Object.assign(obj, selected);
    }
  }

  if (obj.oneOf && Array.isArray(obj.oneOf) && obj.oneOf.length > 0) {
    const nonNullSchemas = obj.oneOf.filter((s) => s && s.type !== "null");
    if (nonNullSchemas.length > 0) {
      const bestIdx = selectBest(nonNullSchemas);
      const selected = nonNullSchemas[bestIdx];
      delete obj.oneOf;
      Object.assign(obj, selected);
    }
  }

  for (const value of Object.values(obj)) {
    if (value && isObject(value)) {
      flattenAnyOfOneOf(value);
    }
  }
}

/**
 * Lowercase Gemini/JSON Schema type keywords for predicate comparisons only.
 * Preserves the emitted casing of `obj.type` (Gemini-native clients send
 * OBJECT/ARRAY/STRING; OpenAI-style schemas send object/array/string).
 *
 * @param {unknown} type - Schema `type` value (string, or other).
 * @returns {unknown} Lowercased string when `type` is a string; otherwise `type`.
 */
function schemaTypeKey(type) {
  return isString(type) ? type.toLowerCase() : type;
}

function typeListIncludes(types, wanted) {
  return types.some((t) => schemaTypeKey(t) === wanted);
}

// Flatten type arrays. Gemini Schema accepts a single type string; when a JSON
// Schema union lists several non-null types, prefer structural clues (object /
// array) then string over boolean/number so leftover `items` on a collapsed
// non-array node can be stripped by enforceTypeConstraints.
// Multi-member unions such as ["number","string"] therefore become "string"
// (upstream 8db1f4a); main previously kept the first non-null entry.
export function flattenTypeArrays(obj) {
  if (!obj || !isObject(obj)) return;

  if (obj.type && Array.isArray(obj.type)) {
    const nonNullTypes = obj.type.filter((t) => schemaTypeKey(t) !== "null");
    if (nonNullTypes.length === 0) {
      obj.type = "string";
    } else if (nonNullTypes.length === 1) {
      obj.type = nonNullTypes[0];
    } else if (obj.properties && typeListIncludes(nonNullTypes, "object")) {
      obj.type = "object";
    } else if (
      obj.items &&
      isObject(obj.items) &&
      Object.keys(obj.items).length > 0 &&
      obj.items.type &&
      typeListIncludes(nonNullTypes, "array")
    ) {
      obj.type = "array";
    } else if (typeListIncludes(nonNullTypes, "string")) {
      obj.type = "string";
    } else if (typeListIncludes(nonNullTypes, "number")) {
      obj.type = "number";
    } else if (typeListIncludes(nonNullTypes, "integer")) {
      obj.type = "integer";
    } else if (typeListIncludes(nonNullTypes, "boolean")) {
      obj.type = "boolean";
    } else {
      obj.type = nonNullTypes[0];
    }
  }

  for (const value of Object.values(obj)) {
    if (value && isObject(value)) {
      flattenTypeArrays(value);
    }
  }
}

// True when `node` carries BOTH a `"null"` branch and at least one non-null
// branch: a `type` array with `"null"` plus a non-null member, or an
// `anyOf`/`oneOf` containing `{ type: "null" }` alongside a non-null member.
// Pure-null unions (no winner to encode) intentionally fall through so the
// existing placeholders pass keeps handling them.
function hasNullBranch(node) {
  if (Array.isArray(node.type)) {
    return node.type.includes("null") && node.type.some((type) => type && type !== "null");
  }
  for (const key of ["anyOf", "oneOf"]) {
    const variants = node[key];
    if (!Array.isArray(variants)) continue;
    if (!variants.some((variant) => variant?.type === "null")) continue;
    if (variants.some((variant) => variant && variant.type !== "null")) return true;
  }
  return false;
}

// Gemini's `responseSchema` accepts OpenAPI's `nullable: true`, not JSON
// Schema null unions. Track null-union node identities in a local Set while
// also stamping them before flattening. The existing flattenAnyOfOneOf pass
// may `Object.assign(obj, selected)`: selected can carry `nullable: false`,
// and a nested selected node can become detached from the schema root. A Set
// deliberately retains those identities until the final re-stamp. No
// schema-visible sentinel is used, so caller-supplied keys cannot influence
// tracking.
export function collectNullableNodes(obj, hits) {
  if (!obj || !isObject(obj)) return;

  if (hasNullBranch(obj)) {
    hits.add(obj);
    obj.nullable = true;
  }

  for (const value of Object.values(obj)) {
    if (value && isObject(value)) collectNullableNodes(value, hits);
  }
}

export function restoreNullableNodes(hits) {
  for (const node of hits) node.nullable = true;
}

/**
 * Infer missing `type: "object"` on schema nodes that carry `properties` but no
 * explicit `type` (Gemini requires the explicit type).
 *
 * Recurses ONLY into real schema nodes — the values of the `properties` map and
 * the `items` schema. Walking every value via `Object.values(obj)` is wrong: when a
 * schema property is itself named "properties", the properties-map dictionary would
 * be mistaken for a schema node and gain `type: "object"`, turning one of the
 * property values into the literal string `"object"` and triggering a Gemini 400.
 * Converts string-valued property shorthand to schema objects and mutates `obj` in place.
 *
 * @param {object} obj - JSON Schema node to normalize (mutated in place).
 * @returns {void}
 */
export function ensureObjectType(obj) {
  if (!obj || !isObject(obj)) return;
  if (obj.properties && !obj.type) obj.type = "object";
  // Recurse only into valid schema nodes: the values of the `properties` map and
  // the `items` schema. Walking every value via Object.values(obj) is wrong: when a
  // schema property is itself named "properties", the properties-map dictionary would
  // be mistaken for a schema node and gain `type: "object"`, turning one of the
  // property values into the literal string "object" -> Gemini 400.
  if (obj.properties && isObject(obj.properties)) {
    for (const [name, value] of Object.entries(obj.properties)) {
      if (isString(value)) {
        const type = value.toLowerCase();
        obj.properties[name] = ["string", "number", "integer", "boolean", "array", "object"].includes(type)
          ? { type }
          : { type: "string", description: value };
      }
      if (obj.properties[name] && isObject(obj.properties[name])) ensureChildType(obj.properties[name]);
    }
  }
  if (obj.items && isObject(obj.items)) ensureChildType(obj.items);
}

// A nested node that only declares `items` is an array (upstream #4798). Left untyped, the
// final predicate pass drops its items. The parameter root stays out: it must be an object.
function ensureChildType(node) {
  if (!node.type && !node.properties && node.items && isObject(node.items)) node.type = "array";
  ensureObjectType(node);
}

// Convert prefixItems (tuple validation) to items — Gemini cannot express tuples,
// and a type:"array" schema without items is rejected with "missing field"
export function convertPrefixItems(obj, preserveNullable = false) {
  if (!obj || !isObject(obj)) return;

  // Native Gemini Schema requires a single object for items, not a tuple or boolean.
  // A tuple is collapsed even without `type: "array"`: untyped and ["array", "null"]
  // nodes only get that type in later phases (9router #4442).
  if (Array.isArray(obj.items)) {
    const nullable = obj.items.some((item) => item?.type === "null");
    const variants = obj.items.filter((item) => item && isObject(item) && !Array.isArray(item) && item.type !== "null");
    const types = [...new Set(variants.map((item) => item.type).filter(isString))];
    obj.items = variants.length > 1 ? { anyOf: variants } : variants[0] ? { ...variants[0] } : { type: "string" };
    if (nullable || types.length > 1) {
      const hint = types.length > 1 ? `Accepts: ${[...types, ...(nullable ? ["null"] : [])].join(" | ")}` : "(nullable)";
      obj.items.description = [obj.items.description, hint].filter(Boolean).join(" ");
      if (nullable && preserveNullable) obj.items.nullable = true;
    }
  } else if (schemaTypeKey(obj.type) === "array" && obj.items === false) {
    obj.description = [obj.description, Array.isArray(obj.prefixItems) && obj.prefixItems.length ? "No additional items allowed" : "No items allowed"].filter(Boolean).join(" ");
    if (Array.isArray(obj.prefixItems) && obj.prefixItems.length) delete obj.items;
    else obj.items = { type: "string" };
  }

  if (Array.isArray(obj.prefixItems) && obj.prefixItems.length > 0) {
    const variants = obj.prefixItems.filter(s => s && s.type !== "null");
    if (!obj.items && variants.length === 1) {
      obj.items = variants[0];
    } else if (!obj.items && variants.length > 1) {
      obj.items = { anyOf: variants };
    }
    delete obj.prefixItems;
  }

  for (const value of Object.values(obj)) {
    if (value && isObject(value)) {
      convertPrefixItems(value, preserveNullable);
    }
  }
}

/**
 * Gemini requires every array schema to carry a typed `items` node.
 * Empty `items: {}` and untyped items objects are filled before placeholders
 * can turn them into object schemas with a `reason` property.
 * Existing `items.type` values keep their original casing (STRING stays STRING).
 *
 * @param {object} obj - Schema node already known to be an array (mutated in place).
 * @returns {void}
 */
function fillArrayItemsPredicate(obj) {
  if (!obj.items || !isObject(obj.items) || Object.keys(obj.items).length === 0) {
    obj.items = { type: "string" };
    return;
  }
  // Case-insensitive: Gemini-native `items: { type: "STRING" }` is already typed.
  if (schemaTypeKey(obj.items.type)) return;
  if (obj.items.properties) {
    obj.items.type = "object";
  } else if (obj.items.items) {
    obj.items.type = "array";
  } else {
    obj.items.type = "string";
  }
}

// Gemini requires items on every array schema — fill a permissive placeholder.
// Compare type case-insensitively so Gemini-native `type:"ARRAY"` is filled too.
export function ensureArrayItems(obj) {
  if (!obj || !isObject(obj)) return;
  if (schemaTypeKey(obj.type) === "array") fillArrayItemsPredicate(obj);
  for (const v of Object.values(obj)) if (v && isObject(v)) ensureArrayItems(v);
}

/**
 * Enforce Gemini protobuf Schema field predicates after placeholders run:
 * - `items` only when type is array (case-insensitive; then items must be typed)
 * - `properties` / `required` only when type is object (case-insensitive)
 *
 * Depends on earlier phases (`ensureObjectType`, `ensureArrayItems`,
 * `addPlaceholders`) having already assigned a `type` on every schema node that
 * should keep `properties`/`required`/`items`. A typeless node is treated as
 * non-object/non-array and those fields are stripped.
 *
 * Recurses only into real schema nodes (property-map values and `items`), never
 * into the properties name-map itself, so a parameter literally named
 * `properties` or `required` is preserved (#4620 / #2884).
 *
 * @param {object} obj - JSON Schema node to normalize (mutated in place).
 * @returns {void}
 */
export function enforceTypeConstraints(obj) {
  if (!obj || !isObject(obj)) return;

  if (obj.properties && isObject(obj.properties)) {
    for (const v of Object.values(obj.properties)) {
      if (v && isObject(v)) enforceTypeConstraints(v);
    }
  }
  if (obj.items && isObject(obj.items)) enforceTypeConstraints(obj.items);

  const typeKey = schemaTypeKey(obj.type);
  if (typeKey === "array") {
    delete obj.properties;
    delete obj.required;
    fillArrayItemsPredicate(obj);
  } else {
    // Non-array schemas MUST NOT carry items
    delete obj.items;
  }

  if (typeKey !== "object") {
    delete obj.properties;
    delete obj.required;
  }
}

// Wrap typeless bare tool parameter maps before sending them to Gemini. Preserve
// object-valued schema keywords and extensions at the root.
export function normalizeGeminiParameterRoot(raw) {
  if (!raw || !isObject(raw) || Array.isArray(raw) || raw.type || (raw.properties && isObject(raw.properties) && !Array.isArray(raw.properties))) return raw;
  const keywords = new Set(["$defs", "additionalItems", "additionalProperties", "contains", "contentSchema", "default", "definitions", "dependencies", "dependentRequired", "dependentSchemas", "discriminator", "else", "example", "externalDocs", "if", "items", "not", "patternProperties", "propertyNames", "then", "unevaluatedItems", "unevaluatedProperties", "xml"]);
  const schema = {};
  const properties = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value && isObject(value) && !Array.isArray(value) && !keywords.has(key) && !key.startsWith("x-")) properties[key] = value;
    else schema[key] = value;
  }
  return { ...schema, type: "object", properties };
}

