/** Reference expansion: legacy tool schemas mutate; structured output copies and rejects unsafe expansion. */
import { isObject, isString } from "../../../../src/shared/utils/typeChecks.js";
// Resolve $ref pointers in-place before removing unsupported keywords.
// Supports #/$defs/<name> and #/definitions/<name> (JSON Schema draft-07 / 2020-12).
// Circular/deeply-nested refs are guarded by a max depth to prevent infinite recursion.
const MAX_REF_DEPTH = 10;

export function resolveJsonSchemaRefs(schema) {
  if (!schema || !isObject(schema)) return;

  // Collect definitions from $defs or definitions
  const defs = schema.$defs || schema.definitions || {};

  function lookupRef(ref) {
    if (!isString(ref)) return null;
    // Support #/$defs/Name and #/definitions/Name
    const match = ref.match(/^#\/(\$defs|definitions)\/(.+)$/);
    if (!match) return null;
    const name = match[2];
    return defs[name] || null;
  }

  function resolve(obj, depth) {
    if (!obj || !isObject(obj) || depth > MAX_REF_DEPTH) return;

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        if (obj[i] && isObject(obj[i]) && obj[i].$ref) {
          const resolved = lookupRef(obj[i].$ref);
          if (resolved) {
            obj[i] = structuredClone(resolved);
            resolve(obj[i], depth + 1);
          }
        } else {
          resolve(obj[i], depth + 1);
        }
      }
      return;
    }

    for (const key of Object.keys(obj)) {
      const val = obj[key];
      if (val && isObject(val)) {
        if (val.$ref) {
          const resolved = lookupRef(val.$ref);
          if (resolved) {
            obj[key] = structuredClone(resolved);
            resolve(obj[key], depth + 1);
          } else {
            // Unresolvable $ref — remove it and mark as string fallback
            delete val.$ref;
            if (Object.keys(val).length === 0) {
              obj[key] = { type: "string", description: "(unresolved reference)" };
            }
          }
        } else {
          resolve(val, depth + 1);
        }
      }
    }
  }

  resolve(schema, 0);

  // Remove the definitions containers after resolving
  delete schema.$defs;
  delete schema.definitions;
}

// Structured output schemas must not silently lose references. Bound both depth and
// expanded nodes so recursive or exponentially expanding input fails locally.
export function resolveStructuredOutputRefs(root) {
  let nodes = 0;
  function fail() {
    const error = new Error("Invalid or too complex structured output schema");
    error.statusCode = 400;
    error.localSchemaError = true;
    throw error;
  }
  function visit(value, active, depth, nameMap = false) {
    if (++nodes > 10000 || depth > 100) fail();
    if (!value || !isObject(value)) return value;
    if (Array.isArray(value)) return value.map((item) => visit(item, active, depth + 1));
    if (!nameMap && Object.hasOwn(value, "$ref")) {
      const ref = value.$ref;
      if (!isString(ref) || !ref.startsWith("#/")) fail();
      let target = root;
      for (const part of ref.slice(2).split("/")) {
        if (/~(?![01])/.test(part)) fail();
        const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
        if (!target || !isObject(target) || !Object.hasOwn(target, key)) fail();
        target = target[key];
      }
      if (!target || !isObject(target) || Array.isArray(target) || active.has(target)) fail();
      const next = new Set(active).add(target);
      const { $ref, ...siblings } = value;
      return { ...visit(target, next, depth + 1), ...visit(siblings, active, depth + 1) };
    }
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      if (nameMap || (key !== "$defs" && key !== "definitions")) {
        const childIsNameMap = !nameMap && ["properties", "patternProperties", "dependentSchemas"].includes(key);
        Object.defineProperty(result, key, { value: visit(child, active, depth + 1, childIsNameMap), enumerable: true, configurable: true, writable: true });
      }
    }
    return result;
  }
  if (!root || !isObject(root) || Array.isArray(root)) fail();
  return visit(root, new Set([root]), 0);
}

