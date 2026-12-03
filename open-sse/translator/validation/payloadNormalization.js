/** In-place outbound sanitation, independent of the optional validation gate.
 * Only root metadata is stripped; nested provider data retains its identity. */
import { isObject, isString } from "../../../src/shared/utils/typeChecks.js";

export const INTERNAL_KEYS = Object.freeze([
"_toolNameMap",
"_claudeCloaked",
"_customToolNames",
"_clientSessionId",
"_cachePrincipalId",
"_kiroUpstreamModel"]
);

// Keys that may legitimately start with "_" in provider payloads (none today,
// but keep a list so future additions are explicit). Anything else starting with
// "_" is treated as suspicious and stripped silently.
const ALLOWED_UNDERSCORE_KEYS = new Set();

/**
 * Coerce a tool parameters root schema whose `type` is null/missing to
 * `type: "object"`. OpenAI-compatible upstreams reject a root schema without an
 * explicit object type ("schema must be a JSON Schema of 'type: \"object\"', got
 * 'type: null'" — 9router#6359 / OmniRoute#6375); clients like the Codex app emit
 * `parameters: { type: null, ... }` for some tools. Root-only: nested null types
 * remain a separate sanitizer concern, combinator roots (anyOf/oneOf/allOf) and
 * explicit root types are preserved, and `properties:{}` is only added when
 * absent/non-object. Mutates the schema in place.
 */
function coerceRootObjectType(schema) {
  if (!schema || !isObject(schema) || Array.isArray(schema)) return;
  const hasOwn = (k) => Object.prototype.hasOwnProperty.call(schema, k);
  // Drop a null root type first (mirroring the upstream sanitizer) so a
  // combinator root carrying `type: null` does not retain the invalid sibling.
  if (hasOwn("type") && schema.type === null) delete schema.type;
  // Explicit root type wins — leave it untouched.
  if (hasOwn("type")) return;
  // Combinator roots carry their own typing — injecting a sibling `type` would
  // change their meaning. Own-property checks, not truthiness.
  if (hasOwn("anyOf") || hasOwn("oneOf") || hasOwn("allOf")) return;
  schema.type = "object";
  if (!schema.properties || !isObject(schema.properties) || Array.isArray(schema.properties)) {
    schema.properties = {};
    // Synthesizing an empty-properties object under a strict validator reads as
    // "no properties allowed"; keep it open to match the upstream sanitizer.
    if (!hasOwn("additionalProperties")) schema.additionalProperties = true;
  }
}

/**
 * Kimi/Moonshot OpenAI-compatible endpoints reject a root tool-schema
 * `anyOf` (diegosouzapw/OmniRoute 99d19f8f3, #10079) even though nested
 * combinators are fine. Merge compatible object branches of the tool's OWN root `anyOf` — never
 * nested `properties.*.anyOf`/`oneOf`/`allOf` roots — and only for the
 * exact source-verified Kimi-family provider ids on the OpenAI wire
 * transport. Mutates schema in place.
 */
const KIMI_ANYOF_PROVIDERS = new Set(["kimi", "kimi-coding"]);

function stripRootAnyOf(schema) {
  if (!schema || !isObject(schema) || Array.isArray(schema)) return;
  const branches = schema.anyOf;
  const plain = (value) => value && isObject(value) && !Array.isArray(value);
  if (!Array.isArray(branches) || !branches.length || !branches.every((branch) =>
    plain(branch) && !Object.prototype.hasOwnProperty.call(branch, "$ref") &&
    (branch.type === undefined || branch.type === "object" || (Array.isArray(branch.type) && branch.type.includes("object"))))) return;
  const properties = plain(schema.properties) ? { ...schema.properties } : {};
  let common;
  for (const branch of branches) {
    if (plain(branch.properties)) for (const [key, value] of Object.entries(branch.properties)) {
      if (!Object.hasOwn(properties, key)) {
        Object.defineProperty(properties, key, { value, enumerable: true, writable: true, configurable: true });
      }
    }
    if (schema.additionalProperties === undefined && branch.additionalProperties !== undefined) schema.additionalProperties = branch.additionalProperties;
    const required = Array.isArray(branch.required) ? branch.required.filter(isString) : [];
    common = common === undefined ? [...new Set(required)] : common.filter((key) => required.includes(key));
  }
  schema.properties = properties;
  const required = [...new Set([...(Array.isArray(schema.required) ? schema.required : []), ...common])].filter((key) => Object.prototype.hasOwnProperty.call(properties, key));
  if (required.length) schema.required = required; else delete schema.required;
  delete schema.anyOf;
  if (schema.type === undefined) schema.type = "object";
}

/**
 * Normalize root `type: null`/missing on tool function parameters before
 * dispatch, covering both OpenAI Chat Completions (`tools[].function.parameters`)
 * and OpenAI Responses flattened (`tools[].parameters`) shapes. Runs regardless
 * of the VALIDATE_OUTBOUND gate so the fix holds for passthrough
 * (source === target) requests too — the reported Codex/OpenAI-compatible case.
 * `context.provider`/`context.transportFormat` additionally gate the Kimi
 * root-`anyOf` strip (#10079) to the exact Kimi-family OpenAI transports;
 * omitted context leaves that behavior a no-op. Mutates `body` in place and
 * returns it. 9router#6359 / OmniRoute#6375.
 */
export function normalizeToolSchemaRoots(body, context = {}) {
  if (!body || !isObject(body) || !Array.isArray(body.tools)) return body;
  const stripAnyOf = context.transportFormat === "openai" && KIMI_ANYOF_PROVIDERS.has(context.provider);
  for (const tool of body.tools) {
    if (!tool || !isObject(tool)) continue;
    // Chat Completions shape: { type: "function", function: { parameters } }
    if (tool.function && isObject(tool.function)) {
      if (stripAnyOf) stripRootAnyOf(tool.function.parameters);
      coerceRootObjectType(tool.function.parameters);
    }
    // Responses flattened shape: { type: "function", parameters }
    if (stripAnyOf) stripRootAnyOf(tool.parameters);
    coerceRootObjectType(tool.parameters);
  }
  return body;
}

// Strip known internal keys (always) and any other underscore-prefixed keys
// (silently — those don't fail validation, they just get removed).
// Mutates the body in place and returns it for convenience.
export function stripInternalKeys(body) {
  if (!body || !isObject(body)) return body;
  // getOwnPropertyNames also catches non-enumerable metadata. Object.keys did
  // not remove legacy `_kiroUpstreamModel` hints before the executor boundary.
  for (const k of Object.getOwnPropertyNames(body)) {
    if (k.startsWith("_") && !ALLOWED_UNDERSCORE_KEYS.has(k)) {
      delete body[k];
    }
  }
  return body;
}

